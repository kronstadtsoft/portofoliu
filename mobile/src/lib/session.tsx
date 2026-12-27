import type { SocialProvider } from '@portfolio/shared'
import { useQueryClient } from '@tanstack/react-query'
import * as AppleAuthentication from 'expo-apple-authentication'
import * as Crypto from 'expo-crypto'
import * as LocalAuthentication from 'expo-local-authentication'
import * as Notifications from 'expo-notifications'
import * as WebBrowser from 'expo-web-browser'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { AppState, Platform } from 'react-native'
import * as v from 'valibot'
import { createDemo, DEMO_SESSION, isDemo } from '@/demo/backend'
import { type ApiClient, ApiError, createApiClient, type FetchLike } from './api'
import { clearCache } from './cache'
import { CALLBACK_URI, DEFAULT_ORIGIN, normalizeOrigin } from './config'
import { CANCELLED, signInCodeOf } from './errors'
import { isFirstStartOfInstall } from './install'
import { createPkcePair, randomToken } from './pkce'
import { resetPrivacyPrefs } from './privacy'
import { dropPushAlerts, loadPushAlerts, PUSH_KEY } from './pushAlerts'
import { cancelAllPortofoliuReminders, resetReminderPrefs } from './reminders'
import { deleteSecureKey, readSecureJson, writeSecureJson } from './storage'
import type { AuthSession, MobileUser } from './types'

const SESSION_KEY = 'portofoliu.session'
const BIOMETRIC_KEY = 'portofoliu.biometric'

WebBrowser.maybeCompleteAuthSession()

const StoredUserSchema = v.object({
  id: v.number(),
  email: v.string(),
  name: v.nullable(v.string()),
  role: v.picklist(['owner', 'agent', 'member']),
  status: v.picklist(['active', 'suspended']),
  verified: v.boolean(),
  plan: v.picklist(['free', 'plus']),
  hasPassword: v.optional(v.boolean()),
  providers: v.optional(v.array(v.picklist(['apple', 'google']))),
})

const StoredSessionSchema = v.object({
  origin: v.string(),
  token: v.string(),
  exp: v.number(),
  user: StoredUserSchema,
})

const BiometricSchema = v.boolean()

export type SessionStatus = 'booting' | 'signed-out' | 'locked' | 'signed-in'

/** The words on the system's own prompt, in the language of the app. */
export interface BiometricPrompt {
  readonly promptMessage: string
  readonly cancelLabel: string
}

export interface SessionContextValue {
  readonly status: SessionStatus
  readonly session: AuthSession | null
  readonly notice: string | null
  readonly biometricEnabled: boolean
  readonly biometricAvailable: boolean
  readonly api: ApiClient
  /** `humanCheck` is the token of a passed human check, needed after `challenge-required`. */
  readonly signIn: (
    origin: string,
    email: string,
    password: string,
    humanCheck?: string,
  ) => Promise<void>
  /** Ends a sign-in that threw `TwoStepRequired`. */
  readonly finishTwoStep: (origin: string, challenge: string, code: string) => Promise<void>
  readonly signInWithSocial: (origin: string, provider: SocialProvider) => Promise<void>
  readonly reauthAppleForDeletion: () => Promise<{
    readonly identityToken: string
    readonly rawNonce: string
  } | null>
  /** Opens a ledger of invented data that never leaves the phone and is never stored. */
  readonly startDemo: () => void
  readonly openSignUp: (origin: string) => Promise<void>
  readonly openForgotPassword: (origin: string) => Promise<void>
  readonly signOut: (notice?: string | null) => Promise<void>
  readonly setBiometricEnabled: (enabled: boolean, prompt: BiometricPrompt) => Promise<boolean>
  readonly unlockWithBiometrics: (prompt: BiometricPrompt) => Promise<boolean>
  readonly clearNotice: () => void
  readonly updateUser: (user: MobileUser) => void
}

const SessionContext = createContext<SessionContextValue | null>(null)

export function SessionProvider({ children }: { readonly children: ReactNode }) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<SessionStatus>('booting')
  const [session, setSession] = useState<AuthSession | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [biometricEnabled, setBiometricEnabledState] = useState(false)
  const [biometricAvailable, setBiometricAvailable] = useState(false)

  const sessionRef = useRef<AuthSession | null>(null)
  sessionRef.current = session

  const biometricRef = useRef(false)
  biometricRef.current = biometricEnabled

  const demoRef = useRef<FetchLike | null>(null)

  const purgeLocal = useCallback(
    async (reasonNotice: string | null): Promise<string | null> => {
      sessionRef.current = null
      demoRef.current = null
      setSession(null)
      setStatus('signed-out')
      setNotice(reasonNotice)
      clearCache()
      queryClient.clear()
      const [pushToken] = await Promise.all([
        dropPushAlerts(),
        // What is still in the tray belongs to the member who left.
        Notifications.dismissAllNotificationsAsync().catch(() => undefined),
        deleteSecureKey(SESSION_KEY),
        cancelAllPortofoliuReminders(),
      ])
      return pushToken
    },
    [queryClient],
  )

  const api = useMemo(
    () =>
      createApiClient({
        // Chosen by address, because a request for the member who just left can still be under way.
        fetchImpl: (url, init) => ((isDemo(url) ? demoRef.current : null) ?? fetch)(url, init),
        getSession: () => sessionRef.current,
        onSessionUpdated: (updated) => {
          sessionRef.current = updated
          setSession(updated)
          void writeSecureJson(SESSION_KEY, updated)
        },
        onSessionEnded: (reason) => {
          void purgeLocal(reason === 'suspended' ? 'suspended' : 'sessionEnded')
        },
      }),
    [purgeLocal],
  )

  // Initial cold-start boot: clear Keychain on fresh iOS install, otherwise open immediately
  // from stored session and verify with `/api/mobile/auth/me` in the background.
  useEffect(() => {
    let active = true
    ;(async () => {
      const [hasHardware, isEnrolled] = await Promise.all([
        LocalAuthentication.hasHardwareAsync().catch(() => false),
        LocalAuthentication.isEnrolledAsync().catch(() => false),
      ])
      if (active) {
        setBiometricAvailable(hasHardware && isEnrolled)
      }

      if (isFirstStartOfInstall()) {
        clearCache()
        await Promise.all([
          deleteSecureKey(SESSION_KEY),
          deleteSecureKey(BIOMETRIC_KEY),
          deleteSecureKey('portofoliu.theme'),
          deleteSecureKey('portofoliu.lang'),
          deleteSecureKey(PUSH_KEY),
          resetPrivacyPrefs(),
          resetReminderPrefs(),
        ])
        if (active) {
          setStatus('signed-out')
        }
        return
      }

      const [stored, bio] = await Promise.all([
        readSecureJson(SESSION_KEY, StoredSessionSchema),
        readSecureJson(BIOMETRIC_KEY, BiometricSchema),
      ])
      if (!active) {
        return
      }
      const bioOn = bio === true && hasHardware && isEnrolled
      setBiometricEnabledState(bioOn)

      if (stored === null) {
        // A demo that was open when the app closed leaves its saved figures and reminders behind.
        clearCache()
        void cancelAllPortofoliuReminders()
        // So does a sign-out that the closing of the app cut short.
        void dropPushAlerts()
        setStatus('signed-out')
        return
      }

      try {
        // Re-validate HTTPS constraint on stored origin (e.g., if moving from dev to release).
        normalizeOrigin(stored.origin)
      } catch {
        await purgeLocal(null)
        return
      }

      void loadPushAlerts()
      sessionRef.current = stored
      setSession(stored)
      setStatus(bioOn ? 'locked' : 'signed-in')

      // Background verification keeps cold start instant while catching revoked sessions.
      api
        .me()
        .then(({ user }) => {
          if (!active || sessionRef.current?.token !== stored.token) {
            return
          }
          const updated: AuthSession = { ...stored, user }
          sessionRef.current = updated
          setSession(updated)
          void writeSecureJson(SESSION_KEY, updated)
        })
        .catch(() => {
          // 401/403 already handled by onSessionEnded; transient network errors keep cached view.
        })
    })()

    return () => {
      active = false
    }
  }, [api, purgeLocal])

  // Re-lock when returning from background if biometric lock is turned on, and refresh hardware
  // enrollment status in case the user just set up Face ID / biometrics in OS Settings.
  useEffect(() => {
    let leftAt: number | null = null
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') {
        leftAt = Date.now()
      } else if (nextState === 'active') {
        void Promise.all([
          LocalAuthentication.hasHardwareAsync().catch(() => false),
          LocalAuthentication.isEnrolledAsync().catch(() => false),
        ]).then(([hasHardware, isEnrolled]) => {
          setBiometricAvailable(hasHardware && isEnrolled)
        })
        if (leftAt !== null) {
          const awayMs = Date.now() - leftAt
          leftAt = null
          if (awayMs > 15_000 && biometricRef.current && sessionRef.current !== null) {
            setStatus('locked')
          }
        }
      }
    })
    return () => subscription.remove()
  }, [])

  const openLedger = useCallback(
    (next: AuthSession) => {
      // Wipe any previous account's snapshots before mounting the new ledger.
      clearCache()
      queryClient.clear()
      sessionRef.current = next
      setSession(next)
      setNotice(null)
      setStatus('signed-in')
    },
    [queryClient],
  )

  const establishSession = useCallback(
    async (next: AuthSession) => {
      openLedger(next)
      await writeSecureJson(SESSION_KEY, next)
    },
    [openLedger],
  )

  const startDemo = useCallback(() => {
    demoRef.current = createDemo()
    openLedger(DEMO_SESSION)
  }, [openLedger])

  const signIn = useCallback(
    async (origin: string, email: string, password: string, humanCheck?: string) => {
      const next = await api.login(origin || DEFAULT_ORIGIN, email, password, humanCheck)
      await establishSession(next)
    },
    [api, establishSession],
  )

  const finishTwoStep = useCallback(
    async (origin: string, challenge: string, code: string) => {
      const next = await api.finishTwoStep(origin || DEFAULT_ORIGIN, challenge, code)
      await establishSession(next)
    },
    [api, establishSession],
  )

  const completeBrowserPkce = useCallback(
    async (origin: string, path: string, extraParams?: Record<string, string>) => {
      const safeOrigin = normalizeOrigin(origin || DEFAULT_ORIGIN)
      const { verifier, challenge, state } = await createPkcePair()
      const params = new URLSearchParams({
        ...extraParams,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state,
      })
      const authUrl = `${safeOrigin}${path}?${params.toString()}`
      const result = await WebBrowser.openAuthSessionAsync(authUrl, CALLBACK_URI, {
        preferEphemeralSession: Platform.OS === 'ios',
      })
      if (result.type !== 'success' || !result.url) {
        throw new Error(CANCELLED)
      }
      const code = signInCodeOf(result.url, state)
      const next = await api.exchangePkce(safeOrigin, code, verifier)
      await establishSession(next)
    },
    [api, establishSession],
  )

  const signInWithSocial = useCallback(
    async (origin: string, provider: SocialProvider) => {
      const safeOrigin = normalizeOrigin(origin || DEFAULT_ORIGIN)
      if (provider === 'apple' && Platform.OS === 'ios') {
        const available = await AppleAuthentication.isAvailableAsync().catch(() => false)
        if (available) {
          const rawNonce = randomToken(32)
          const hashedNonce = await Crypto.digestStringAsync(
            Crypto.CryptoDigestAlgorithm.SHA256,
            rawNonce,
            { encoding: Crypto.CryptoEncoding.HEX },
          )
          let credential: AppleAuthentication.AppleAuthenticationCredential
          try {
            credential = await AppleAuthentication.signInAsync({
              requestedScopes: [
                AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
                AppleAuthentication.AppleAuthenticationScope.EMAIL,
              ],
              nonce: hashedNonce,
            })
          } catch (err) {
            if (
              typeof err === 'object' &&
              err !== null &&
              (err as { code?: unknown }).code === 'ERR_REQUEST_CANCELED'
            ) {
              throw new Error(CANCELLED)
            }
            throw err
          }
          if (!credential.identityToken) {
            throw new ApiError('Apple did not return an identity token.', 401, 'apple-unverified')
          }
          const fullName = [credential.fullName?.givenName, credential.fullName?.familyName]
            .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
            .join(' ')
            .trim()
          const next = await api.loginWithAppleNative(safeOrigin, {
            identityToken: credential.identityToken,
            rawNonce,
            authorizationCode: credential.authorizationCode ?? null,
            fullName: fullName || null,
          })
          await establishSession(next)
          return
        }
      }
      await completeBrowserPkce(safeOrigin, `/auth/${provider}`, { mode: 'mobile' })
    },
    [api, completeBrowserPkce, establishSession],
  )

  const reauthAppleForDeletion = useCallback(async () => {
    if (Platform.OS !== 'ios') {
      return null
    }
    const available = await AppleAuthentication.isAvailableAsync().catch(() => false)
    if (!available) {
      return null
    }
    const rawNonce = randomToken(32)
    const hashedNonce = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      rawNonce,
      { encoding: Crypto.CryptoEncoding.HEX },
    )
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [],
        nonce: hashedNonce,
      })
      if (!credential.identityToken) {
        return null
      }
      return { identityToken: credential.identityToken, rawNonce }
    } catch {
      return null
    }
  }, [])

  const openSignUp = useCallback(async (origin: string) => {
    const safeOrigin = normalizeOrigin(origin || DEFAULT_ORIGIN)
    await WebBrowser.openBrowserAsync(`${safeOrigin}/signup`)
  }, [])

  const openForgotPassword = useCallback(async (origin: string) => {
    const safeOrigin = normalizeOrigin(origin || DEFAULT_ORIGIN)
    await WebBrowser.openBrowserAsync(`${safeOrigin}/forgot-password`)
  }, [])

  const signOut = useCallback(
    async (reasonNotice: string | null = null) => {
      const previous = sessionRef.current
      const pushToken = await purgeLocal(reasonNotice)
      if (previous !== null && !isDemo(previous.origin)) {
        void api.revokeSession(previous, pushToken)
      }
    },
    [api, purgeLocal],
  )

  const setBiometricEnabled = useCallback(
    async (enabled: boolean, prompt: BiometricPrompt): Promise<boolean> => {
      if (enabled) {
        const auth = await LocalAuthentication.authenticateAsync(prompt)
        if (!auth.success) {
          return false
        }
      }
      setBiometricEnabledState(enabled)
      await writeSecureJson(BIOMETRIC_KEY, enabled)
      return true
    },
    [],
  )

  const unlockWithBiometrics = useCallback(async (prompt: BiometricPrompt): Promise<boolean> => {
    const auth = await LocalAuthentication.authenticateAsync(prompt)
    if (auth.success) {
      setStatus('signed-in')
      return true
    }
    return false
  }, [])

  const clearNotice = useCallback(() => setNotice(null), [])

  const updateUser = useCallback((user: MobileUser) => {
    const current = sessionRef.current
    if (current === null) {
      return
    }
    const updated: AuthSession = { ...current, user }
    sessionRef.current = updated
    setSession(updated)
    void writeSecureJson(SESSION_KEY, updated)
  }, [])

  const value = useMemo<SessionContextValue>(
    () => ({
      status,
      session,
      notice,
      biometricEnabled,
      biometricAvailable,
      api,
      signIn,
      finishTwoStep,
      signInWithSocial,
      reauthAppleForDeletion,
      startDemo,
      openSignUp,
      openForgotPassword,
      signOut,
      setBiometricEnabled,
      unlockWithBiometrics,
      clearNotice,
      updateUser,
    }),
    [
      status,
      session,
      notice,
      biometricEnabled,
      biometricAvailable,
      api,
      signIn,
      finishTwoStep,
      signInWithSocial,
      reauthAppleForDeletion,
      startDemo,
      openSignUp,
      openForgotPassword,
      signOut,
      setBiometricEnabled,
      unlockWithBiometrics,
      clearNotice,
      updateUser,
    ],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext)
  if (ctx === null) {
    throw new Error('useSession must be used inside SessionProvider')
  }
  return ctx
}
