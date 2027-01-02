import {
  type AccountScope,
  EXPECTED_UPDATED_AT_HEADER,
  type HistoryImportAnswer,
  type HoldingsImportAnswer,
  type LabelLocale,
  type PortfolioReturn,
  type PushDevice,
  SESSION_SECONDS,
  type ShownOverTime,
  type SummaryPeriod,
  TWO_STEP_REQUIRED_CODE,
  type UnrecordedDividend,
} from '@portfolio/shared'
import type { InstrumentMatch } from '@portfolio/shared/instruments'
import { File } from 'expo-file-system'
import { Platform } from 'react-native'
import { attachmentName } from './attachmentName'
import { normalizeOrigin } from './config'
import type {
  AccountFigures,
  AccountItem,
  ActivityData,
  AlertsPageData,
  AuthSession,
  CalendarData,
  DashboardData,
  EventDetailView,
  ExposureData,
  FundFileData,
  HistoryRange,
  HoldingAlertsData,
  HoldingExposureData,
  HoldingsResponse,
  HoldingTransactionsData,
  MethodologyData,
  MethodologyHistory,
  MobileUser,
  PendingSplit,
  ResearchDetailData,
  ResearchListData,
  SettingsData,
  SocialProvidersStatus,
  SummaryData,
} from './types'

/** The server takes `mobile/0.1.0` for the first app, which knew fewer currencies. */
const CLIENT_HEADER = `mobile/0.2.0 ${Platform.OS}`
const REQUEST_TIMEOUT_MS = 20_000
const EXPORT_TIMEOUT_MS = 60_000

/** The fields of an import form, by name. One name may come more than once. */
export type ImportFields = readonly (readonly [name: string, value: string])[]

export interface PickedFile {
  readonly uri: string
  readonly name: string
  readonly mimeType: string
}

/**
 * Expo's `fetch` sends a part by its bytes, and refuses React Native's `{ uri, name, type }`. The
 * demo reads the file from `uri` itself.
 */
const filePart = ({ uri, name, mimeType }: PickedFile): Blob =>
  ({
    uri,
    name,
    type: mimeType,
    bytes: () => new File(uri).bytes(),
  }) as unknown as Blob

export class ApiError extends Error {
  readonly status: number
  readonly code: string | null
  readonly fields: Readonly<Record<string, string>>
  /** What the words for `code` have to mention, such as a currency. */
  readonly about: string | null

  constructor(
    message: string,
    status: number,
    code: string | null = null,
    fields: Readonly<Record<string, string>> = {},
    about: string | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
    this.about = about
  }
}

/** The first step of a sign-in was right. The challenge and a code from the member's app end it. */
export class TwoStepRequired extends ApiError {
  readonly challenge: string

  constructor(message: string, status: number, challenge: string) {
    super(message, status, TWO_STEP_REQUIRED_CODE)
    this.name = 'TwoStepRequired'
    this.challenge = challenge
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export interface ClientHooks {
  readonly getSession: () => AuthSession | null
  readonly onSessionUpdated: (session: AuthSession) => void
  readonly onSessionEnded: (reason: 'expired' | 'suspended') => void
  readonly fetchImpl?: FetchLike
  readonly allowHttp?: boolean
}

function parseErrorPayload(body: unknown, status: number): ApiError {
  if (typeof body === 'object' && body !== null) {
    const rec = body as Record<string, unknown>
    const msg = typeof rec['error'] === 'string' ? rec['error'] : `Request failed (${status}).`
    const code = typeof rec['code'] === 'string' ? rec['code'] : null
    const challenge = rec['challenge']
    if (code === TWO_STEP_REQUIRED_CODE && typeof challenge === 'string') {
      return new TwoStepRequired(msg, status, challenge)
    }
    const rawFields = rec['fields']
    const fields: Record<string, string> = {}
    if (typeof rawFields === 'object' && rawFields !== null) {
      for (const [k, val] of Object.entries(rawFields)) {
        if (typeof val === 'string') {
          fields[k] = val
        }
      }
    }
    const about = typeof rec['about'] === 'string' ? rec['about'] : null
    return new ApiError(msg, status, code, fields, about)
  }
  return new ApiError(`Request failed (${status}).`, status)
}

export function createApiClient(hooks: ClientHooks) {
  const fetchFn = hooks.fetchImpl ?? fetch
  let refreshing: Promise<AuthSession | null> | null = null

  async function rawRequest(
    origin: string,
    path: string,
    init: RequestInit = {},
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<Response> {
    const safeOrigin = normalizeOrigin(origin, hooks.allowHttp)
    const headers = new Headers(init.headers)
    headers.set('X-Portofoliu-Client', CLIENT_HEADER)
    headers.set('Accept', 'application/json')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await fetchFn(`${safeOrigin}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ApiError('The server took too long to respond. Try again.', 0, 'timeout')
      }
      throw new ApiError('Could not reach Portofoliu. Check your connection.', 0, 'network')
    } finally {
      clearTimeout(timer)
    }
  }

  function refreshSession(current: AuthSession): Promise<AuthSession | null> {
    if (refreshing !== null) {
      return refreshing
    }
    refreshing = (async () => {
      try {
        const res = await rawRequest(current.origin, '/api/mobile/auth/refresh', {
          method: 'POST',
          headers: { Authorization: `Bearer ${current.token}` },
        })
        if (res.status === 401) {
          hooks.onSessionEnded('expired')
          return null
        }
        if (res.status === 403) {
          const errBody = await res.json().catch(() => null)
          if (
            typeof errBody === 'object' &&
            errBody !== null &&
            (errBody as Record<string, unknown>)['code'] === 'account-suspended'
          ) {
            hooks.onSessionEnded('suspended')
            return null
          }
          return null
        }
        if (!res.ok) {
          return null
        }
        const data = (await res.json()) as { token?: string; exp?: number; user?: MobileUser }
        if (typeof data.token !== 'string' || typeof data.exp !== 'number') {
          return null
        }
        const updated: AuthSession = {
          origin: current.origin,
          token: data.token,
          exp: data.exp,
          user: data.user ?? current.user,
        }
        hooks.onSessionUpdated(updated)
        return updated
      } catch {
        return null
      } finally {
        refreshing = null
      }
    })()
    return refreshing
  }

  async function authedFetch(
    path: string,
    init: RequestInit = {},
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<Response> {
    let session = hooks.getSession()
    if (session === null) {
      throw new ApiError('Sign in to continue.', 401, 'signed-out')
    }
    const nowSec = Math.floor(Date.now() / 1000)
    if (session.exp > 0 && session.exp - nowSec < SESSION_SECONDS / 2) {
      const renewed = await refreshSession(session)
      if (renewed !== null) {
        session = renewed
      }
    }
    const send = (tok: string) => {
      const headers = new Headers(init.headers)
      headers.set('Authorization', `Bearer ${tok}`)
      return rawRequest(session.origin, path, { ...init, headers }, timeoutMs)
    }

    let response = await send(session.token)
    if (response.status === 401) {
      const renewed = await refreshSession(session)
      if (renewed === null) {
        if (hooks.getSession() !== null) {
          hooks.onSessionEnded('expired')
        }
        throw new ApiError('Your session ended. Sign in again.', 401, 'session-ended')
      }
      response = await send(renewed.token)
      if (response.status === 401) {
        hooks.onSessionEnded('expired')
        throw new ApiError('Your session ended. Sign in again.', 401, 'session-ended')
      }
    }
    if (response.status === 403) {
      const cloned = await response
        .clone()
        .json()
        .catch(() => null)
      if (
        typeof cloned === 'object' &&
        cloned !== null &&
        (cloned as Record<string, unknown>)['code'] === 'account-suspended'
      ) {
        hooks.onSessionEnded('suspended')
      }
    }
    return response
  }

  async function authedJson<T>(
    path: string,
    init: RequestInit = {},
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    const response = await authedFetch(path, init, timeoutMs)
    const body = await response.json().catch(() => null)
    if (!response.ok) {
      throw parseErrorPayload(body, response.status)
    }
    return body as T
  }

  /** Every way of signing in answers the same session. */
  async function openSession(origin: string, path: string, payload: object): Promise<AuthSession> {
    const safeOrigin = normalizeOrigin(origin, hooks.allowHttp)
    const response = await rawRequest(safeOrigin, path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const body = await response.json().catch(() => null)
    if (!response.ok) {
      throw parseErrorPayload(body, response.status)
    }
    const data = body as { token: string; exp: number; user: MobileUser }
    return { origin: safeOrigin, token: data.token, exp: data.exp, user: data.user }
  }

  function jsonBody(body: Record<string, unknown>, expectedUpdatedAt?: string | null): RequestInit {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (expectedUpdatedAt) {
      headers[EXPECTED_UPDATED_AT_HEADER] = expectedUpdatedAt
    }
    return { headers, body: JSON.stringify(body) }
  }

  async function importStep<Answer>(
    path: string,
    fields: ImportFields,
    file: PickedFile | null,
  ): Promise<Answer> {
    const form = new FormData()
    for (const [name, value] of fields) {
      form.append(name, value)
    }
    if (file !== null) {
      form.append('file', filePart(file))
    }
    const response = await authedFetch(path, { method: 'POST', body: form }, EXPORT_TIMEOUT_MS)
    const body = await response.json().catch(() => null)
    if (!response.ok || body === null) {
      throw parseErrorPayload(body, response.status)
    }
    return body as Answer
  }

  return {
    login(
      origin: string,
      email: string,
      password: string,
      humanCheck?: string,
    ): Promise<AuthSession> {
      return openSession(origin, '/api/mobile/auth/login', { email, password, humanCheck })
    },

    exchangePkce(origin: string, code: string, codeVerifier: string): Promise<AuthSession> {
      return openSession(origin, '/api/mobile/auth/exchange', { code, codeVerifier })
    },

    /** Ends a sign-in that threw `TwoStepRequired`, with a code from the app or a recovery code. */
    finishTwoStep(origin: string, challenge: string, code: string): Promise<AuthSession> {
      return openSession(origin, '/api/mobile/auth/two-step', { challenge, code })
    },

    async getAuthProviders(origin: string): Promise<SocialProvidersStatus> {
      const safeOrigin = normalizeOrigin(origin, hooks.allowHttp)
      const response = await rawRequest(safeOrigin, '/api/mobile/auth/providers', {
        method: 'GET',
      })
      const body = (await response
        .json()
        .catch(() => null)) as Partial<SocialProvidersStatus> | null
      if (!response.ok || body === null) {
        return { google: false, appleWeb: false, appleNative: false }
      }
      return {
        google: body.google === true,
        appleWeb: body.appleWeb === true,
        appleNative: body.appleNative === true,
      }
    },

    loginWithAppleNative(
      origin: string,
      payload: {
        readonly identityToken: string
        readonly rawNonce: string
        readonly authorizationCode?: string | null
        readonly fullName?: string | null
      },
    ): Promise<AuthSession> {
      return openSession(origin, '/api/mobile/auth/apple', payload)
    },

    /** `pushToken` is the address of a phone that had alerts on, which end with the session. */
    async revokeSession(session: AuthSession, pushToken: string | null = null): Promise<void> {
      try {
        await rawRequest(session.origin, '/api/mobile/auth/logout', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ pushToken }),
        })
      } catch {
        // Sign-out always completes locally first; background revoke is best-effort.
      }
    },

    me(): Promise<{ readonly user: MobileUser }> {
      return authedJson('/api/mobile/auth/me')
    },

    getDashboard(range: HistoryRange): Promise<DashboardData> {
      return authedJson(`/api/mobile/dashboard?range=${encodeURIComponent(range)}`)
    },

    refreshPrices(): Promise<{ readonly state: string; readonly message: string }> {
      return authedJson('/api/mobile/refresh-prices', { method: 'POST' }, 30_000)
    },

    acknowledgeAlerts(ids: readonly number[]): Promise<unknown> {
      return authedJson('/api/mobile/alerts/acknowledge', {
        method: 'POST',
        ...jsonBody(ids.length === 1 ? { id: ids[0] } : { ids }),
      })
    },

    getAlerts(): Promise<AlertsPageData> {
      return authedJson('/api/mobile/alerts')
    },

    getHoldings(group: 'account' | 'category'): Promise<HoldingsResponse> {
      return authedJson(`/api/mobile/holdings?group=${group}`)
    },

    getHoldingAlerts(id: number): Promise<HoldingAlertsData> {
      return authedJson(`/api/mobile/holdings/${id}/alerts`)
    },

    /** The latest entries, with the one that is named even when it is older. */
    getHoldingTransactions(id: number, entry?: number): Promise<HoldingTransactionsData> {
      const query = entry === undefined ? '' : `?entry=${entry}`
      return authedJson(`/api/mobile/holdings/${id}/transactions${query}`)
    },

    getWholeReturn(scope: AccountScope | null, lang: LabelLocale): Promise<PortfolioReturn> {
      return authedJson(
        `/api/mobile/return?lang=${lang}${scope === null ? '' : `&account=${scope}`}`,
      )
    },

    getSummary(period: SummaryPeriod): Promise<SummaryData> {
      return authedJson(`/api/mobile/summary?period=${period}`)
    },

    getActivity(all: boolean, lang: LabelLocale): Promise<ActivityData> {
      return authedJson(`/api/mobile/activity?lang=${lang}${all ? '&all=1' : ''}`)
    },

    /** One period as a line, beside one index. Null when the daily prices did not load. */
    getReturnOverTime(asked: {
      readonly account?: string
      readonly period?: string
      readonly index?: string
      readonly lang: LabelLocale
    }): Promise<{ readonly overTime: ShownOverTime | null }> {
      return authedJson(`/api/mobile/return/over-time?${new URLSearchParams(asked)}`)
    },

    findInstruments(typed: string): Promise<{ readonly matches: readonly InstrumentMatch[] }> {
      return authedJson(`/api/mobile/instruments?${new URLSearchParams({ q: typed })}`)
    },

    getExposure(lang: LabelLocale): Promise<ExposureData> {
      return authedJson(`/api/mobile/exposure?lang=${lang}`)
    },

    getHoldingExposure(id: number, lang: LabelLocale): Promise<HoldingExposureData> {
      return authedJson(`/api/mobile/holdings/${id}/exposure?lang=${lang}`)
    },

    readFundFile(id: number, file: PickedFile, lang: LabelLocale): Promise<FundFileData> {
      return importStep(`/api/mobile/holdings/${id}/fund-file?lang=${lang}`, [], file)
    },

    saveHoldingExposure(
      id: number,
      body: Record<string, unknown>,
      expectedUpdatedAt?: string | null,
    ): Promise<unknown> {
      return authedJson(`/api/mobile/holdings/${id}/exposure`, {
        method: 'POST',
        ...jsonBody(body, expectedUpdatedAt),
      })
    },

    skipDividend({ holdingId, day }: UnrecordedDividend): Promise<unknown> {
      return authedJson(`/api/mobile/holdings/${holdingId}/skip-dividend`, {
        method: 'POST',
        ...jsonBody({ day }),
      })
    },

    confirmHoldingValue(id: number, expectedUpdatedAt: string | null): Promise<unknown> {
      return authedJson(`/api/mobile/holdings/${id}/confirm-value`, {
        method: 'POST',
        ...jsonBody({}, expectedUpdatedAt),
      })
    },

    answerSplit(
      { holdingId, splitAt, quantity }: PendingSplit,
      answer: 'applied' | 'kept',
    ): Promise<unknown> {
      return authedJson(`/api/mobile/holdings/${holdingId}/split`, {
        method: 'POST',
        ...jsonBody({ splitAt, quantity, answer }),
      })
    },

    createTransaction(body: Record<string, unknown>): Promise<unknown> {
      return authedJson('/api/mobile/transactions', { method: 'POST', ...jsonBody(body) })
    },

    updateTransaction(
      id: number,
      body: Record<string, unknown>,
      expectedUpdatedAt?: string | null,
    ): Promise<unknown> {
      return authedJson(`/api/mobile/transactions/${id}`, {
        method: 'PATCH',
        ...jsonBody(body, expectedUpdatedAt),
      })
    },

    deleteTransaction(id: number): Promise<unknown> {
      return authedJson(`/api/mobile/transactions/${id}`, { method: 'DELETE' })
    },

    createHolding(body: Record<string, unknown>): Promise<unknown> {
      return authedJson('/api/mobile/holdings', { method: 'POST', ...jsonBody(body) })
    },

    updateHolding(
      id: number,
      body: Record<string, unknown>,
      expectedUpdatedAt?: string | null,
    ): Promise<unknown> {
      return authedJson(`/api/mobile/holdings/${id}`, {
        method: 'PATCH',
        ...jsonBody(body, expectedUpdatedAt),
      })
    },

    deleteHolding(id: number): Promise<unknown> {
      return authedJson(`/api/mobile/holdings/${id}`, { method: 'DELETE' })
    },

    getAccounts(): Promise<{ readonly accounts: readonly AccountItem[] }> {
      return authedJson('/api/mobile/accounts')
    },

    getAccount(scope: AccountScope, lang: LabelLocale): Promise<AccountFigures> {
      return authedJson(`/api/mobile/accounts/${scope}?lang=${lang}`)
    },

    createAccount(body: Record<string, unknown>): Promise<unknown> {
      return authedJson('/api/mobile/accounts', { method: 'POST', ...jsonBody(body) })
    },

    updateAccount(
      id: number,
      body: Record<string, unknown>,
      expectedUpdatedAt?: string | null,
    ): Promise<unknown> {
      return authedJson(`/api/mobile/accounts/${id}`, {
        method: 'PATCH',
        ...jsonBody(body, expectedUpdatedAt),
      })
    },

    deleteAccount(id: number): Promise<unknown> {
      return authedJson(`/api/mobile/accounts/${id}`, { method: 'DELETE' })
    },

    getResearch(params?: {
      status?: string
      q?: string
      sort?: string
    }): Promise<ResearchListData> {
      const qs = new URLSearchParams()
      if (params?.status) {
        qs.set('status', params.status)
      }
      if (params?.q) {
        qs.set('q', params.q)
      }
      if (params?.sort) {
        qs.set('sort', params.sort)
      }
      const suffix = qs.toString() ? `?${qs.toString()}` : ''
      return authedJson(`/api/mobile/research${suffix}`)
    },

    getResearchDetail(id: number | string): Promise<ResearchDetailData> {
      return authedJson(`/api/mobile/research/${id}`)
    },

    createResearch(body: Record<string, unknown>): Promise<unknown> {
      return authedJson('/api/mobile/research', { method: 'POST', ...jsonBody(body) })
    },

    updateResearch(
      id: number | string,
      body: Record<string, unknown>,
      expectedUpdatedAt?: string | null,
    ): Promise<unknown> {
      return authedJson(`/api/mobile/research/${id}`, {
        method: 'PATCH',
        ...jsonBody(body, expectedUpdatedAt),
      })
    },

    deleteResearch(id: number | string): Promise<unknown> {
      return authedJson(`/api/mobile/research/${id}`, { method: 'DELETE' })
    },

    confirmBuyZone(id: number | string): Promise<unknown> {
      return authedJson(`/api/mobile/research/${id}/confirm-zone`, { method: 'POST' })
    },

    addResearchUpdate(
      id: number | string,
      body: { note: string; date?: string; priceAtUpdate?: number | null },
    ): Promise<unknown> {
      return authedJson(`/api/mobile/research/${id}/updates`, {
        method: 'POST',
        ...jsonBody(body),
      })
    },

    /** The first alert also decides the language of the alert emails. */
    createAlert(body: Record<string, unknown>, lang: LabelLocale): Promise<unknown> {
      return authedJson(`/api/mobile/alerts?lang=${lang}`, { method: 'POST', ...jsonBody(body) })
    },

    updateAlert(id: number, body: Record<string, unknown>): Promise<unknown> {
      return authedJson(`/api/mobile/alerts/${id}`, { method: 'PATCH', ...jsonBody(body) })
    },

    deleteAlert(id: number): Promise<unknown> {
      return authedJson(`/api/mobile/alerts/${id}`, { method: 'DELETE' })
    },

    /** One step of the import of past transactions: a file or a list to read, or its answers. */
    importHistory(
      fields: ImportFields,
      file: PickedFile | null,
      lang: LabelLocale,
    ): Promise<HistoryImportAnswer> {
      return importStep(`/api/mobile/transactions/import?lang=${lang}`, fields, file)
    },

    /** The same for the holdings of one account. */
    importHoldings(fields: ImportFields, file: PickedFile | null): Promise<HoldingsImportAnswer> {
      return importStep('/api/mobile/holdings/import', fields, file)
    },

    async uploadResearchArtifact(
      researchId: string,
      file: PickedFile,
      type: string,
      notes?: string,
    ): Promise<unknown> {
      const form = new FormData()
      form.append('type', type)
      if (notes && notes.trim() !== '') {
        form.append('notes', notes.trim())
      }
      form.append('file', filePart(file))
      return await authedJson(
        `/api/mobile/research/${encodeURIComponent(researchId)}/artifacts`,
        { method: 'POST', body: form },
        EXPORT_TIMEOUT_MS,
      )
    },

    async downloadArtifactBytes(
      artifactId: number,
      fallbackName: string,
    ): Promise<{
      readonly bytes: Uint8Array
      readonly filename: string
      readonly mimeType: string
    }> {
      const response = await authedFetch(
        `/api/mobile/artifacts/${artifactId}/file`,
        { method: 'GET' },
        EXPORT_TIMEOUT_MS,
      )
      if (!response.ok) {
        const errBody = await response.json().catch(() => null)
        throw parseErrorPayload(errBody, response.status)
      }
      const disposition = response.headers.get('Content-Disposition') ?? ''
      const filename = attachmentName(disposition) ?? fallbackName
      const mimeType = response.headers.get('Content-Type') ?? 'application/octet-stream'
      return { bytes: new Uint8Array(await response.arrayBuffer()), filename, mimeType }
    },

    deleteArtifact(id: number): Promise<unknown> {
      return authedJson(`/api/mobile/artifacts/${id}`, { method: 'DELETE' })
    },

    getCalendar(month?: string, type?: string): Promise<CalendarData> {
      const qs = new URLSearchParams()
      if (month) {
        qs.set('month', month)
      }
      if (type) {
        qs.set('type', type)
      }
      const suffix = qs.toString() ? `?${qs.toString()}` : ''
      return authedJson(`/api/mobile/calendar${suffix}`)
    },

    getEvent(id: number): Promise<EventDetailView> {
      return authedJson(`/api/mobile/events/${id}`)
    },

    createEvent(body: Record<string, unknown>): Promise<unknown> {
      return authedJson('/api/mobile/events', { method: 'POST', ...jsonBody(body) })
    },

    updateEvent(
      id: number,
      body: Record<string, unknown>,
      expectedUpdatedAt?: string | null,
    ): Promise<unknown> {
      return authedJson(`/api/mobile/events/${id}`, {
        method: 'PATCH',
        ...jsonBody(body, expectedUpdatedAt),
      })
    },

    deleteEvent(id: number): Promise<unknown> {
      return authedJson(`/api/mobile/events/${id}`, { method: 'DELETE' })
    },

    getMethodology(lang: LabelLocale): Promise<MethodologyData> {
      return authedJson(`/api/mobile/methodology?lang=${lang}`)
    },

    getMethodologyHistory(id: number, lang: LabelLocale): Promise<MethodologyHistory> {
      return authedJson(`/api/mobile/methodology/${id}?lang=${lang}`)
    },

    startMethodology(start: 'skeleton' | 'blank'): Promise<{ readonly id: number | null }> {
      return authedJson('/api/mobile/methodology', { method: 'POST', ...jsonBody({ start }) })
    },

    updateMethodology(
      id: number,
      body: Record<string, unknown>,
      expectedUpdatedAt?: string | null,
    ): Promise<unknown> {
      return authedJson(`/api/mobile/methodology/${id}`, {
        method: 'PATCH',
        ...jsonBody(body, expectedUpdatedAt),
      })
    },

    deleteMethodology(id: number): Promise<unknown> {
      return authedJson(`/api/mobile/methodology/${id}`, { method: 'DELETE' })
    },

    getSettings(): Promise<SettingsData> {
      return authedJson('/api/mobile/settings')
    },

    updateSettings(body: Record<string, unknown>): Promise<unknown> {
      return authedJson('/api/mobile/settings', { method: 'PATCH', ...jsonBody(body) })
    },

    registerPushDevice(device: PushDevice): Promise<unknown> {
      return authedJson('/api/mobile/push-device', { method: 'POST', ...jsonBody({ ...device }) })
    },

    forgetPushDevice(token: string): Promise<unknown> {
      return authedJson('/api/mobile/push-device/forget', {
        method: 'POST',
        ...jsonBody({ token }),
      })
    },

    deleteApiKey(id: number): Promise<unknown> {
      return authedJson(`/api/mobile/api-keys/${id}`, { method: 'DELETE' })
    },

    async downloadExportBytes(): Promise<{
      readonly bytes: Uint8Array
      readonly filename: string
    }> {
      const response = await authedFetch(
        '/api/mobile/export',
        { method: 'POST' },
        EXPORT_TIMEOUT_MS,
      )
      if (!response.ok) {
        const errBody = await response.json().catch(() => null)
        throw parseErrorPayload(errBody, response.status)
      }
      const disposition = response.headers.get('Content-Disposition') ?? ''
      const filename =
        attachmentName(disposition) ?? `portofoliu-${new Date().toISOString().slice(0, 10)}.zip`
      return { bytes: new Uint8Array(await response.arrayBuffer()), filename }
    },

    deleteMembership(
      confirmEmail: string,
      currentPassword: string,
      appleReauth?: { readonly identityToken: string; readonly rawNonce: string } | null,
    ): Promise<{ readonly ok: boolean }> {
      return authedJson(
        '/api/mobile/delete-membership',
        {
          method: 'POST',
          ...jsonBody({
            confirmEmail,
            currentPassword,
            ...(appleReauth
              ? {
                  appleIdentityToken: appleReauth.identityToken,
                  appleRawNonce: appleReauth.rawNonce,
                }
              : {}),
          }),
        },
        EXPORT_TIMEOUT_MS,
      )
    },
  }
}

export type ApiClient = ReturnType<typeof createApiClient>
