import { Ionicons } from '@expo/vector-icons'
import type { SocialProvider } from '@portfolio/shared'
import * as AppleAuthentication from 'expo-apple-authentication'
import * as Haptics from 'expo-haptics'
import * as WebBrowser from 'expo-web-browser'
import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useI18n } from '@/i18n'
import { ApiError, TwoStepRequired } from '@/lib/api'
import { DEFAULT_ORIGIN, isDevRuntime, PRIVACY_URL, TERMS_URL } from '@/lib/config'
import { errorText, signInErrorText } from '@/lib/errors'
import { closeKeyboard } from '@/lib/keyboard'
import { useSession } from '@/lib/session'
import type { SocialProvidersStatus } from '@/lib/types'
import {
  Button,
  Card,
  Disclaimer,
  Field,
  Notice,
  ScreenScroll,
  type TextInputHandle,
  type ViewHandle,
  Wordmark,
} from '@/ui/primitives'
import { fonts, MAX_FONT_SCALE, radius, space, TOUCH, useColors } from '@/ui/theme'
import { CodeStep } from './CodeStep'
import { HumanCheck } from './HumanCheck'

export function SignInScreen() {
  const c = useColors()
  const isDark = useColorScheme() === 'dark'
  const { t } = useI18n()
  const {
    api,
    signIn,
    finishTwoStep,
    signInWithSocial,
    startDemo,
    openSignUp,
    openForgotPassword,
    notice,
    clearNotice,
  } = useSession()

  const [origin, setOrigin] = useState(DEFAULT_ORIGIN)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [socialBusy, setSocialBusy] = useState<SocialProvider | null>(null)
  const [providers, setProviders] = useState<SocialProvidersStatus>({
    google: false,
    appleWeb: false,
    appleNative: false,
  })
  const [appleNativeAvailable, setAppleNativeAvailable] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [checkingHuman, setCheckingHuman] = useState(false)
  const [challenge, setChallenge] = useState<string | null>(null)

  const emailRef = useRef<TextInputHandle>(null)
  const passwordRef = useRef<TextInputHandle>(null)
  const submitRef = useRef<ViewHandle>(null)

  useEffect(() => {
    let active = true
    if (Platform.OS === 'ios') {
      void AppleAuthentication.isAvailableAsync()
        .then((ok) => {
          if (active) {
            setAppleNativeAvailable(ok)
          }
        })
        .catch(() => undefined)
    }
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      void api
        .getAuthProviders(origin)
        .then((status) => {
          if (active) {
            setProviders(status)
          }
        })
        .catch(() => {
          if (active) {
            setProviders({ google: false, appleWeb: false, appleNative: false })
          }
        })
    }, 200)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [api, origin])

  const showNativeApple = Platform.OS === 'ios' && appleNativeAvailable && providers.appleNative
  const showWebApple = !showNativeApple && providers.appleWeb
  const showApple = showNativeApple || showWebApple
  const showGoogle = providers.google
  const anyBusy = busy || socialBusy !== null

  const noticeText =
    notice === 'suspended'
      ? t.auth.suspended
      : notice === 'sessionEnded'
        ? t.auth.sessionEnded
        : null

  async function handleSignIn(humanCheck?: string) {
    clearNotice()
    setError(null)
    if (!email.trim() || !password) {
      setError(t.auth.missingCredentials)
      // The message is at the top, out of sight while the keyboard is up.
      void closeKeyboard(emailRef.current, passwordRef.current)
      return
    }
    setBusy(true)
    await closeKeyboard(emailRef.current, passwordRef.current)
    try {
      await signIn(origin, email.trim(), password, humanCheck)
      setPassword('')
    } catch (err) {
      if (err instanceof ApiError && err.code === 'challenge-required') {
        setCheckingHuman(true)
      } else if (err instanceof TwoStepRequired) {
        setPassword('')
        setChallenge(err.challenge)
      } else {
        setError(errorText(err, t))
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleSocialSignIn(provider: SocialProvider) {
    clearNotice()
    setError(null)
    setSocialBusy(provider)
    await closeKeyboard(emailRef.current, passwordRef.current)
    void Haptics.selectionAsync()
    try {
      await signInWithSocial(origin, provider)
    } catch (err) {
      if (err instanceof TwoStepRequired) {
        setChallenge(err.challenge)
        return
      }
      setError(signInErrorText(err, t, t.auth.socialFailed))
    } finally {
      setSocialBusy(null)
    }
  }

  if (challenge !== null) {
    return (
      <CodeStep
        onCode={(code) => finishTwoStep(origin, challenge, code)}
        onRestart={(reason) => {
          setChallenge(null)
          setError(reason)
        }}
      />
    )
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
      <ScreenScroll
        keyboardAware={true}
        contentStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          padding: space.xl,
          paddingBottom: space.xl,
          maxWidth: 440,
        }}
      >
        <View style={{ gap: space.sm }}>
          <Wordmark size={26} />
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{
              fontFamily: fonts.display,
              fontSize: 30,
              lineHeight: 36,
              letterSpacing: -0.8,
              color: c.ink,
              marginTop: space.sm,
            }}
          >
            {t.auth.signInTitle}
          </Text>
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}
          >
            {t.auth.signInLede}
          </Text>
        </View>

        {noticeText ? <Notice tone="warn">{noticeText}</Notice> : null}
        {error ? <Notice tone="alert">{error}</Notice> : null}

        {showApple || showGoogle ? (
          <View style={{ gap: space.sm }}>
            {showNativeApple ? (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                buttonStyle={
                  isDark
                    ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                    : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
                }
                cornerRadius={radius.sm}
                style={{ width: '100%', height: TOUCH }}
                onPress={() => {
                  if (!anyBusy) {
                    void handleSocialSignIn('apple')
                  }
                }}
              />
            ) : showWebApple ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.auth.continueWithApple}
                disabled={anyBusy}
                onPress={() => void handleSocialSignIn('apple')}
                style={({ pressed }) => [
                  styles.socialBtn,
                  {
                    backgroundColor: c.ink,
                    borderColor: c.ink,
                    opacity: anyBusy ? 0.55 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                {socialBusy === 'apple' ? (
                  <ActivityIndicator size="small" color={c.paper} />
                ) : (
                  <>
                    <Ionicons name="logo-apple" size={18} color={c.paper} />
                    <Text
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      style={[styles.socialBtnText, { color: c.paper }]}
                    >
                      {t.auth.continueWithApple}
                    </Text>
                  </>
                )}
              </Pressable>
            ) : null}

            {showGoogle ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.auth.continueWithGoogle}
                disabled={anyBusy}
                onPress={() => void handleSocialSignIn('google')}
                style={({ pressed }) => [
                  styles.socialBtn,
                  {
                    backgroundColor: c.surface,
                    borderColor: c.hairline,
                    opacity: anyBusy ? 0.55 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                {socialBusy === 'google' ? (
                  <ActivityIndicator size="small" color={c.ink} />
                ) : (
                  <>
                    <Ionicons name="logo-google" size={17} color={c.ink} />
                    <Text
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      style={[styles.socialBtnText, { color: c.ink }]}
                    >
                      {t.auth.continueWithGoogle}
                    </Text>
                  </>
                )}
              </Pressable>
            ) : null}

            <View style={styles.dividerRow}>
              <View style={[styles.dividerLine, { backgroundColor: c.hairline }]} />
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{
                  fontFamily: fonts.mono,
                  fontSize: 11,
                  letterSpacing: 1.2,
                  textTransform: 'uppercase',
                  color: c.inkFaint,
                }}
              >
                {t.auth.orEmail}
              </Text>
              <View style={[styles.dividerLine, { backgroundColor: c.hairline }]} />
            </View>
          </View>
        ) : null}

        <Card style={{ gap: space.md }}>
          {isDevRuntime() ? (
            <Field
              label={t.auth.serverLabel}
              value={origin}
              onChangeText={setOrigin}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="http://localhost:5173"
            />
          ) : null}

          <Field
            inputRef={emailRef}
            label={t.auth.email}
            value={email}
            onChangeText={setEmail}
            placeholder={t.auth.emailPlaceholder}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />

          <Field
            inputRef={passwordRef}
            keepWith={submitRef}
            label={t.auth.password}
            value={password}
            onChangeText={setPassword}
            placeholder={t.auth.passwordPlaceholder}
            secureTextEntry={true}
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            autoComplete="password"
            returnKeyType="done"
            onSubmitEditing={() => void handleSignIn()}
          />

          <Button
            label={busy ? t.auth.signingIn : t.auth.signInButton}
            busy={busy}
            disabled={socialBusy !== null}
            onPress={() => void handleSignIn()}
            ref={submitRef}
          />

          <Pressable
            accessibilityRole="link"
            onPress={() => void openForgotPassword(origin)}
            style={{ minHeight: TOUCH, justifyContent: 'center' }}
          >
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontSize: 14, color: c.accent, fontWeight: '500' }}
            >
              {t.auth.forgotPassword}
            </Text>
          </Pressable>
        </Card>

        <View style={{ gap: space.sm, alignItems: 'center' }}>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'center',
              columnGap: 6,
              minHeight: TOUCH,
              paddingHorizontal: space.md,
            }}
          >
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 14, color: c.inkSoft }}>
              {t.auth.signUpPrompt}
            </Text>
            <Pressable
              accessibilityRole="link"
              onPress={() => void openSignUp(origin)}
              hitSlop={10}
            >
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 14, fontWeight: '600', color: c.accent }}
              >
                {t.auth.signUpLink}
              </Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <FooterLink
              label={t.auth.privacy}
              onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL)}
            />
            <Text style={{ color: c.inkFaint }}>·</Text>
            <FooterLink
              label={t.auth.terms}
              onPress={() => void WebBrowser.openBrowserAsync(TERMS_URL)}
            />
          </View>
          {/* Kept quiet for members, but visible: App Review signs in through it, by this label. */}
          <FooterLink role="button" label={t.auth.tryDemo} disabled={anyBusy} onPress={startDemo} />
        </View>

        <Disclaimer text={t.disclaimer} />
      </ScreenScroll>
      {checkingHuman ? (
        <HumanCheck
          origin={origin}
          onPassed={(token) => {
            setCheckingHuman(false)
            void handleSignIn(token)
          }}
          onFailed={() => {
            setCheckingHuman(false)
            setError(t.auth.humanCheckFailed)
          }}
          onCancel={() => setCheckingHuman(false)}
        />
      ) : null}
    </SafeAreaView>
  )
}

function FooterLink({
  label,
  onPress,
  role = 'link',
  disabled = false,
}: {
  readonly label: string
  readonly onPress: () => void
  readonly role?: 'link' | 'button'
  readonly disabled?: boolean
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole={role}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: TOUCH, justifyContent: 'center' }}
    >
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 13, color: c.inkFaint }}>
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  socialBtn: {
    minHeight: TOUCH,
    borderRadius: radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: space.lg,
  },
  socialBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingTop: space.xs,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
})
