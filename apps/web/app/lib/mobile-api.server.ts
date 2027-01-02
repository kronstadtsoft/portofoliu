import {
  ACCOUNT_SUSPENDED_CODE,
  addressLimitKey,
  CURRENT_UPDATED_AT,
  clientBucketOf,
  dailyMovement,
  describeError,
  EMAIL_UNCONFIRMED_CODE,
  EXPECTED_UPDATED_AT_HEADER,
  EXPOSURE_FIELDS,
  eventRepeatOf,
  exposureLabel,
  type HistoryImportAnswer,
  type HoldingsImportAnswer,
  IN_VALUES_PER_QUERY,
  isPushPlatform,
  type LabelLocale,
  LIABILITY_KIND,
  lentName,
  MCP_URL,
  namedSplit,
  oldestOf,
  type PushPlatform,
  readPushDevice,
  scopeOf,
  shownOverTime,
  summaryPeriodOf,
  TWO_STEP_EXPIRED_CODE,
  TWO_STEP_REQUIRED_CODE,
  TWO_STEP_TOO_MANY_CODE,
  TWO_STEP_WRONG_CODE,
  withinRateLimit,
} from '@portfolio/shared'
import { askedLanguage } from '../i18n/language'
import { readAccountFigures } from './account-figures.server'
import { activityFilterOf } from './activity-filter'
import { holdingUnwatched, watchBlockedBecause } from './alerts'
import {
  alertEventsPath,
  confirmBuyZoneDoc,
  keepEmailLanguage,
  readAlertBoard,
  readAlertInbox,
  readAlertsPage,
  readHoldingAlerts,
} from './alerts.server'
import { readAllTransactions } from './all-transactions.server'
import { apiKeySection, apiKeyUsageQuery } from './api-keys'
import {
  isoDay,
  parseMonth,
  parseType,
  readEvents,
  shapeCalendar,
  UPCOMING_LIMIT,
} from './calendar-data'
import { readMonthEvents } from './calendar-data.server'
import { asUser, type CmsUser, cmsFetch, cmsOrigin, firstError } from './cms.server'
import { finishSecondStep, login } from './cms-auth.server'
import {
  eventSubjects,
  getSettings,
  latestPrices,
  listAccounts,
  listSnapshotsSince,
  listTags,
  noteIdsBySymbol,
} from './cms-docs.server'
import { asNumber, asRecord, asRelationId, asText, docsOf, query } from './cms-json'
import { CMS_COOKIE } from './cookies.server'
import { dividendsIfRead, skipDividend } from './dividends.server'
import { readExpectedDividends } from './expected-dividends.server'
import { CONTENTS, exposureIn, FORGET_CONTENTS } from './exposure'
import { readExposurePage, readHoldingExposure } from './exposure.server'
import { currencyLostBy } from './first-app.server'
import { formatDay, formatSince, formatStamp, startOfDayIn } from './formats'
import { contentsIn, readFund } from './fund-file.server'
import { historyOf, historyRangeOf, rangeStart, readFrom } from './history'
import { importHistoryData } from './history-import.server'
import { groupModeOf, shapeHoldings } from './holdings-data'
import { importHoldingsData } from './holdings-import.server'
import { searchInstruments } from './instruments.server'
import { symbolFinder } from './isin-lookup.server'
import { lastConfirmedAt } from './last-confirmed'
import { todayIso } from './ledger-fields'
import { log } from './log.server'
import {
  authFailureResponse,
  bearerTokenOf,
  cmsReaderForToken,
  MobileApiError,
  type MobileCmsReader,
  mobileJson,
  openMobileAuthCode,
  verifyMobileUser,
} from './mobile-auth.server'
import { type FormFailure, failureText, readFailure, WRITE_FALLBACK } from './payload-errors'
import { readPeriodSummary } from './period-summary.server'
import { createBlank, createFromSkeleton, listPolicies, listVersions } from './policy.server'
import { toPolicy } from './policy-fields'
import { computePortfolio, refreshAfterSave, refreshPrices } from './portfolio.server'
import { artifactName, shapeResearchDetail } from './research-detail'
import { quoteSymbolsOf, shapeResearchList } from './research-list'
import { readResearchList } from './research-list.server'
import { readRevisionTimeline } from './research-revisions.server'
import { attachArtifact, LOG_ATTEMPTS, OVERSIZE, oversizeRequest } from './research-write.server'
import { readSettings, readSettingsTags } from './settings-fields'
import {
  completeSocialLogin,
  revokeAppleTokens,
  socialProvidersOf,
  verifyAppleNativeSignIn,
} from './social-auth.server'
import { answerSplit } from './split-answer.server'
import { pendingSplits, SPLIT_REFUSAL_MESSAGE } from './split-notices'
import { readHoldingTransactions, readWholeReturn, recordOnce } from './transactions.server'
import { TURNSTILE_UNCONFIGURED_MESSAGE, verifyTurnstile } from './turnstile.server'

const UNKNOWN_CLIENT = 'unknown'

const OK = 200

const CREATED = 201

const BAD_REQUEST = 400

const UNAUTHORIZED = 401

const FORBIDDEN = 403

const NOT_FOUND = 404

const METHOD_NOT_ALLOWED = 405

const CONFLICT = 409

const TOO_LARGE = 413

const TOO_MANY_REQUESTS = 429

const BAD_GATEWAY = 502

const SERVICE_UNAVAILABLE = 503

const EPOCH = '1970-01-01T00:00:00.000Z'

const API_KEYS_QUERY = '/api/api-keys?depth=0&limit=50&sort=-createdAt'

const TEMPLATES_QUERY = '/api/checklist-templates?depth=0&limit=50&sort=name'

const NUMERIC_ID = /^\d+$/

interface AuthedContext {
  readonly env: Env
  readonly request: Request
  readonly token: string
  readonly user: CmsUser
  readonly cms: MobileCmsReader
  readonly url: URL
  /** Keeps the worker running for work that the answer does not wait for. */
  readonly background: ExecutionContext
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await request.json()
    return asRecord(parsed)
  } catch {
    return null
  }
}

function checkIpLimit(
  env: Env,
  request: Request,
  binding: 'LOGIN_LIMITER',
  action: string,
): Promise<boolean> {
  return withinRateLimit({
    binding,
    key: `${action}:${clientBucketOf(request.headers) ?? UNKNOWN_CLIENT}`,
    limiter: env[binding],
    log,
  })
}

async function checkAddressBusy(env: Env, email: string): Promise<boolean> {
  const secret = env.SIGNUP_SECRET
  if (secret === undefined || secret === '') {
    return false
  }
  const within = await withinRateLimit({
    binding: 'LOGIN_ACCOUNT_LIMITER',
    key: await addressLimitKey(secret, 'login', email),
    limiter: env.LOGIN_ACCOUNT_LIMITER,
    log,
  })
  return !within
}

/** Past the address limit a sign-in needs a token from `/human-check`, spent on this one try. */
async function humanCheckRefusal(
  env: Env,
  request: Request,
  token: unknown,
): Promise<Response | null> {
  const outcome = await verifyTurnstile(
    env,
    request,
    typeof token === 'string' ? token : '',
    'login',
  )
  switch (outcome) {
    case 'ok':
      return null
    case 'missing':
      // Builds up to 0.1.0 (104) show this text and offer the browser; later ones open the check.
      return mobileJson(
        {
          code: 'challenge-required',
          error:
            'This address has been tried several times in the last minute. Complete sign-in in the browser to continue.',
        },
        TOO_MANY_REQUESTS,
      )
    case 'unconfigured':
      return mobileJson(
        { code: 'challenge-unavailable', error: TURNSTILE_UNCONFIGURED_MESSAGE },
        SERVICE_UNAVAILABLE,
      )
    default:
      return mobileJson(
        { code: 'challenge-failed', error: 'The human check did not pass. Sign in again.' },
        FORBIDDEN,
      )
  }
}

// ---- Unauthenticated auth routes -------------------------------------------------------------

async function handleLogin(env: Env, request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  if (!(await checkIpLimit(env, request, 'LOGIN_LIMITER', 'login'))) {
    return mobileJson(
      {
        code: 'too-many-attempts',
        error: 'Too many sign-in attempts from this connection. Wait a minute and try again.',
      },
      TOO_MANY_REQUESTS,
    )
  }
  const body = await readJsonBody(request)
  const email = typeof body?.['email'] === 'string' ? body['email'].trim() : ''
  const password = typeof body?.['password'] === 'string' ? body['password'] : ''
  if (email === '' || password === '') {
    return mobileJson({ error: 'Enter your email address and password.' }, BAD_REQUEST)
  }
  if (await checkAddressBusy(env, email)) {
    const refused = await humanCheckRefusal(env, request, body?.['humanCheck'])
    if (refused !== null) {
      return refused
    }
  }
  const result = await login(env, email, password)
  if (!result.ok) {
    if (result.kind === 'two-step') {
      return secondStepAnswer(result.challenge)
    }
    if (result.kind === 'suspended') {
      return mobileJson({ code: ACCOUNT_SUSPENDED_CODE, error: result.message }, FORBIDDEN)
    }
    if (result.kind === 'unconfirmed') {
      return mobileJson({ code: EMAIL_UNCONFIRMED_CODE, error: result.message }, FORBIDDEN)
    }
    return mobileJson(
      {
        code: result.kind === 'unavailable' ? 'unavailable' : 'wrong-credentials',
        error: result.message,
      },
      result.kind === 'unavailable' ? BAD_GATEWAY : UNAUTHORIZED,
    )
  }
  return mobileJson({ token: result.token, exp: result.exp, user: result.user }, OK)
}

// An app from before two-step sign-in shows this sentence and has no field for the code; its
// browser sign-in asks for one.
const SECOND_STEP_IN_APP =
  'This membership uses two-step sign-in. Enter the code from your authenticator app, or choose ' +
  '“Continue in browser” if this version of the app does not ask for it.'

const secondStepAnswer = (challenge: string): Response =>
  mobileJson({ code: TWO_STEP_REQUIRED_CODE, challenge, error: SECOND_STEP_IN_APP }, UNAUTHORIZED)

const SECOND_STEP_REFUSALS = {
  'wrong-code': { code: TWO_STEP_WRONG_CODE, status: UNAUTHORIZED },
  'too-many': { code: TWO_STEP_TOO_MANY_CODE, status: TOO_MANY_REQUESTS },
  expired: { code: TWO_STEP_EXPIRED_CODE, status: UNAUTHORIZED },
  suspended: { code: ACCOUNT_SUSPENDED_CODE, status: FORBIDDEN },
  unavailable: { code: 'unavailable', status: BAD_GATEWAY },
} as const

async function handleSecondStep(env: Env, request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  if (!(await checkIpLimit(env, request, 'LOGIN_LIMITER', 'two-step'))) {
    return mobileJson(
      {
        code: 'too-many-attempts',
        error: 'Too many attempts from this connection. Wait a minute and try again.',
      },
      TOO_MANY_REQUESTS,
    )
  }
  const body = await readJsonBody(request)
  const challenge = typeof body?.['challenge'] === 'string' ? body['challenge'] : ''
  const code = typeof body?.['code'] === 'string' ? body['code'] : ''
  if (challenge === '' || code.trim() === '') {
    return mobileJson({ error: 'Enter the code from your authenticator app.' }, BAD_REQUEST)
  }
  const done = await finishSecondStep(env, challenge, code)
  if (done.ok) {
    return mobileJson({ token: done.token, exp: done.exp, user: done.user }, OK)
  }
  const { code: refusal, status } = SECOND_STEP_REFUSALS[done.kind]
  return mobileJson({ code: refusal, error: done.message }, status)
}

async function handleExchange(env: Env, request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  if (!(await checkIpLimit(env, request, 'LOGIN_LIMITER', 'mobile-exchange'))) {
    return mobileJson(
      {
        code: 'too-many-attempts',
        error: 'Too many attempts from this connection. Wait a minute and try again.',
      },
      TOO_MANY_REQUESTS,
    )
  }
  const body = await readJsonBody(request)
  const code = typeof body?.['code'] === 'string' ? body['code'] : ''
  const verifier = typeof body?.['codeVerifier'] === 'string' ? body['codeVerifier'] : ''
  const opened = await openMobileAuthCode(env.SIGNUP_SECRET ?? '', code, verifier, new Date())
  if (opened === null) {
    return mobileJson(
      { code: 'sign-in-expired', error: 'That sign-in code is invalid or expired.' },
      UNAUTHORIZED,
    )
  }
  const state = await verifyMobileUser(env, opened.token)
  if (state.kind !== 'user') {
    return authFailureResponse(state)
  }
  if (state.user.id !== opened.userId) {
    return mobileJson(
      { code: 'sign-in-expired', error: 'That sign-in code is invalid or expired.' },
      UNAUTHORIZED,
    )
  }
  return mobileJson({ token: opened.token, exp: opened.exp, user: state.user }, OK)
}

function handleAuthProviders(env: Env, request: Request): Response {
  if (request.method !== 'GET') {
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  return mobileJson(socialProvidersOf(env), OK)
}

async function handleAppleNativeLogin(env: Env, request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  if (!(await checkIpLimit(env, request, 'LOGIN_LIMITER', 'mobile-apple'))) {
    return mobileJson(
      {
        code: 'too-many-attempts',
        error: 'Too many sign-in attempts from this connection. Wait a minute and try again.',
      },
      TOO_MANY_REQUESTS,
    )
  }
  if (!socialProvidersOf(env).appleNative) {
    return mobileJson({ error: 'Sign in with Apple is not enabled on this server.' }, BAD_REQUEST)
  }
  const body = await readJsonBody(request)
  const identityToken =
    typeof body?.['identityToken'] === 'string' ? body['identityToken'].trim() : ''
  const rawNonce = typeof body?.['rawNonce'] === 'string' ? body['rawNonce'].trim() : ''
  const authorizationCode =
    typeof body?.['authorizationCode'] === 'string' && body['authorizationCode'].trim() !== ''
      ? body['authorizationCode'].trim()
      : null
  const fullName =
    typeof body?.['fullName'] === 'string' && body['fullName'].trim() !== ''
      ? body['fullName'].trim()
      : null

  if (identityToken === '' || rawNonce === '') {
    return mobileJson({ error: 'Missing Apple sign-in credentials.' }, BAD_REQUEST)
  }
  const verified = await verifyAppleNativeSignIn(env, {
    identityToken,
    rawNonce,
    authorizationCode,
  })
  if (verified === null) {
    return mobileJson(
      { code: 'apple-unverified', error: 'Could not verify your Apple sign-in token. Try again.' },
      UNAUTHORIZED,
    )
  }
  const outcome = await completeSocialLogin(env, {
    provider: 'apple',
    subject: verified.verified.sub,
    email: verified.verified.email,
    emailVerified: verified.verified.emailVerified,
    name: fullName ?? verified.verified.name,
    revocationToken: verified.sealedRevocationToken,
    member: null,
  })
  if (!outcome.ok) {
    if (outcome.kind === 'two-step') {
      return secondStepAnswer(outcome.challenge)
    }
    if (outcome.kind === 'suspended') {
      return mobileJson({ code: ACCOUNT_SUSPENDED_CODE, error: outcome.message }, FORBIDDEN)
    }
    if (outcome.kind === 'full') {
      return mobileJson({ code: 'registration-full', error: outcome.message }, CONFLICT)
    }
    return mobileJson(
      {
        code: outcome.kind === 'unavailable' ? 'unavailable' : undefined,
        error: outcome.message,
      },
      outcome.kind === 'unavailable' ? BAD_GATEWAY : BAD_REQUEST,
    )
  }
  return mobileJson({ token: outcome.token, exp: outcome.exp, user: outcome.user }, OK)
}

// ---- Authenticated session routes ------------------------------------------------------------

async function handleRefresh(ctx: AuthedContext): Promise<Response> {
  if (ctx.request.method !== 'POST') {
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  const response = await ctx.cms.fetch('/api/users/refresh-token', { method: 'POST' })
  if (!response.ok) {
    return mobileJson(
      { code: 'session-ended', error: 'Your session ended. Sign in again.' },
      UNAUTHORIZED,
    )
  }
  const body = asRecord(await response.json().catch(() => null))
  const refreshedToken = body?.['refreshedToken']
  const exp = body?.['exp']
  const user = asUser(body?.['user']) ?? ctx.user
  if (typeof refreshedToken !== 'string' || typeof exp !== 'number') {
    return mobileJson(
      { code: 'unavailable', error: 'Your session could not be renewed.' },
      BAD_GATEWAY,
    )
  }
  return mobileJson({ token: refreshedToken, exp, user }, OK)
}

async function handleLogout(ctx: AuthedContext): Promise<Response> {
  if (ctx.request.method !== 'POST') {
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  // Before the session ends, because only its member may forget the phone.
  const pushToken = (await readJsonBody(ctx.request))?.['pushToken']
  if (typeof pushToken === 'string') {
    await forwardWrite(ctx, '/api/push-devices/forget', 'POST', { token: pushToken }).catch(
      () => undefined,
    )
  }
  await cmsFetch(ctx.env, '/api/users/logout', {
    method: 'POST',
    headers: { Cookie: `${CMS_COOKIE}=${ctx.token}` },
  }).catch(() => undefined)
  return mobileJson({ ok: true }, OK)
}

// ---- Ledger reads and mutations --------------------------------------------------------------

const refusalBody = (failure: FormFailure) => ({
  about: failure.about,
  code: failure.code,
  error: failureText(failure, WRITE_FALLBACK),
  fields: failure.fields,
})

async function forwardWrite(
  ctx: AuthedContext,
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: Record<string, unknown>,
  expectedUpdatedAt = ctx.request.headers.get(EXPECTED_UPDATED_AT_HEADER),
): Promise<Response> {
  const lost =
    method === 'PATCH' && body !== undefined
      ? await currencyLostBy(ctx.request, ctx.cms, path, body)
      : null
  if (lost !== null) {
    return mobileJson(
      {
        code: 'app-too-old',
        error: `This version of the app does not know ${lost}. Update the app, or make this change on the website.`,
      },
      BAD_REQUEST,
    )
  }
  const headers = new Headers()
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json')
  }
  if (expectedUpdatedAt !== null && expectedUpdatedAt !== '') {
    headers.set(EXPECTED_UPDATED_AT_HEADER, expectedUpdatedAt)
  }
  const response = await ctx.cms.fetch(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (response.status === CONFLICT) {
    const err = await firstError(response.clone())
    const currentUpdatedAt = asText(err.data?.[CURRENT_UPDATED_AT])
    return mobileJson(
      {
        code: 'stale-write',
        currentUpdatedAt,
        error: 'This record changed elsewhere after you opened it. Reload and try again.',
      },
      CONFLICT,
    )
  }
  if (!response.ok) {
    return mobileJson(
      refusalBody(await readFailure(response, WRITE_FALLBACK)),
      response.status >= 400 && response.status < 600 ? response.status : BAD_REQUEST,
    )
  }
  const data = await response.json().catch(() => ({ ok: true }))
  return mobileJson(data, method === 'POST' ? CREATED : OK)
}

async function handleDashboard(ctx: AuthedContext): Promise<Response> {
  const range = historyRangeOf(ctx.url.searchParams.get('range'))
  const now = new Date()
  const [portfolio, inbox, stored] = await Promise.all([
    computePortfolio(ctx.cms),
    readAlertInbox(ctx.cms, now),
    listSnapshotsSince(ctx.cms, readFrom(range, now) ?? EPOCH).catch(() => null),
  ])
  const { breakdown, previousClose, timeZone } = portfolio
  const since = rangeStart(range, new Date(startOfDayIn(now, timeZone)))
  const history = stored === null ? null : historyOf(stored, breakdown.baseCurrency, since)
  const manualAsOf = new Map(portfolio.holdings.map((row) => [row.id, row.manualValueAsOf]))
  const lastConfirmed = breakdown.holdings.map((holding) => lastConfirmedAt(holding, manualAsOf))
  const day = dailyMovement(breakdown, previousClose)
  const accountNames = new Map(portfolio.accounts.map((account) => [account.id, account.name]))
  const dividends = await dividendsIfRead(ctx.cms, portfolio)

  return mobileJson({
    user: ctx.user,
    range,
    timeZone,
    baseCurrency: breakdown.baseCurrency,
    asOf: breakdown.asOf,
    asOfLabel: formatStamp(breakdown.asOf, timeZone) ?? breakdown.asOf,
    staleSince: formatSince(oldestOf(lastConfirmed), timeZone),
    netWorth: breakdown.netWorth,
    grossAssets: breakdown.grossAssets,
    totalLiabilities: breakdown.totalLiabilities,
    valuedCount: breakdown.valuedCount,
    unvaluedCount: breakdown.unvaluedCount,
    staleCount: breakdown.staleCount,
    dayChangePct: day.movement?.changePct ?? null,
    dayChangeNote:
      day.movement === null
        ? day.note
        : day.movement.changePct === null
          ? 'the earlier day was stored at zero'
          : `vs. ${formatStamp(day.movement.since, timeZone) ?? day.movement.since}`,
    dayChangeSince: day.movement === null ? null : day.movement.since,
    dayChangeGap: day.reason,
    byKind: breakdown.byKind,
    targets: portfolio.targets,
    history:
      history === null
        ? null
        : {
            ...history,
            fromLabel: formatDay(history.points[0]?.date ?? null) ?? '',
          },
    inbox,
    holdings: breakdown.holdings.map((holding) => ({
      ...holding,
      accountName:
        holding.accountId === null ? 'Held directly' : (accountNames.get(holding.accountId) ?? '—'),
      staleSince: formatSince(lastConfirmedAt(holding, manualAsOf), timeZone),
    })),
    accounts: portfolio.accounts,
    dividendCount: dividends.length,
    splits: pendingSplits(portfolio.holdings, portfolio.splits),
  })
}

/** Names are written here in the language of the phone, whose engine cannot name countries. */
const labelLocaleOf = ({ url }: AuthedContext): LabelLocale =>
  url.searchParams.get('lang') === 'ro' ? 'ro' : 'en'

async function handleExposure(ctx: AuthedContext): Promise<Response> {
  const locale = labelLocaleOf(ctx)
  const { currency, split, look } = await readExposurePage(ctx.cms)
  const named = namedSplit(split, (field, key) => exposureLabel(field, key, locale))
  return mobileJson({ ...named, currency, look })
}

async function handleHoldingExposure(ctx: AuthedContext, id: string): Promise<Response> {
  const found = await readHoldingExposure(ctx.cms, id, labelLocaleOf(ctx))
  return found === null
    ? mobileJson({ code: 'not-found', error: 'Holding not found.' }, NOT_FOUND)
    : mobileJson(found)
}

/** Both lists come as text, each with the list lent by another holding when it had one. */
async function handleExposureSave(ctx: AuthedContext, id: string): Promise<Response> {
  const body = (await readJsonBody(ctx.request)) ?? {}
  const form = new FormData()
  for (const field of EXPOSURE_FIELDS) {
    const text = body[field]
    const lent = body[lentName(field)]
    if (typeof text !== 'string') {
      return mobileJson({ error: 'Send both lists as text.' }, BAD_REQUEST)
    }
    form.set(field, text)
    if (typeof lent === 'string') {
      form.set(lentName(field), lent)
    }
  }
  // The companies read from the file of the fund, or null to forget them.
  const { contents } = body
  if (contents === null) {
    form.set(FORGET_CONTENTS, 'yes')
  } else if (typeof contents === 'string') {
    form.set(CONTENTS, contents)
  }
  const read = exposureIn(form)
  return read.ok
    ? forwardWrite(ctx, `/api/holdings/${id}`, 'PATCH', { ...read.value, ...contentsIn(form) })
    : mobileJson(refusalBody(read.failure), BAD_REQUEST)
}

/** What the editor of a fund should show after its file was read. Nothing is saved. */
async function handleFundFile(ctx: AuthedContext): Promise<Response> {
  const form = await uploadedForm(ctx.request)
  if (form instanceof Response) {
    return form
  }
  const read = await readFund(form, labelLocaleOf(ctx))
  if (!('fund' in read)) {
    return mobileJson({ code: read.code, error: read.message }, BAD_REQUEST)
  }
  const { fund, draft } = read
  return mobileJson({
    fund,
    sectors: draft['sectors'] ?? null,
    countries: draft['countries'] ?? null,
    contents: draft[CONTENTS],
  })
}

async function handleDividendSkip(ctx: AuthedContext, id: string): Promise<Response> {
  const day = asText((await readJsonBody(ctx.request))?.['day'])
  if (day === null) {
    return mobileJson({ error: 'Send the day of the dividend.' }, BAD_REQUEST)
  }
  const failure = await skipDividend(ctx.cms, id, day)
  return failure === null
    ? mobileJson({ ok: true }, OK)
    : mobileJson(refusalBody(failure), BAD_REQUEST)
}

const accountAsked = ({ url }: AuthedContext) => scopeOf(url.searchParams.get('account'))

async function handleHoldingsGet(ctx: AuthedContext): Promise<Response> {
  const mode = groupModeOf(ctx.url.searchParams.get('group'))
  const [portfolio, notes] = await Promise.all([
    computePortfolio(ctx.cms),
    noteIdsBySymbol(ctx.cms),
  ])
  const shaped = shapeHoldings(portfolio, mode, notes)
  const dividends = await dividendsIfRead(ctx.cms, portfolio)
  return mobileJson({
    shaped,
    holdings: portfolio.holdings,
    dividends,
    splits: pendingSplits(portfolio.holdings, portfolio.splits),
    accounts: portfolio.accounts,
    baseCurrency: portfolio.breakdown.baseCurrency,
    timeZone: portfolio.timeZone,
  })
}

async function handleResearchList(ctx: AuthedContext): Promise<Response> {
  const [{ notes, tags }, settings] = await Promise.all([
    readResearchList(ctx.cms),
    getSettings(ctx.cms),
  ])
  const prices = await latestPrices(ctx.cms, quoteSymbolsOf(notes))
  const shaped = shapeResearchList({
    notes,
    tags,
    prices,
    params: ctx.url.searchParams,
    staleAfterMinutes: settings.priceStaleAfterMinutes,
    upsideBasis: settings.ledgerUpsideBasis,
    now: new Date(),
  })
  return mobileJson({ ...shaped, timeZone: settings.timeZone })
}

async function handleResearchDetail(ctx: AuthedContext, id: string): Promise<Response> {
  const doc = asRecord(await ctx.cms.readMaybe(`/api/research/${id}?depth=1`))
  if (doc === null) {
    return mobileJson({ code: 'not-found', error: 'Research note not found.' }, NOT_FOUND)
  }
  const now = new Date()
  const quoteSymbol = asText(doc['quoteSymbol'])
  const [prices, settings, templatesBody, tags] = await Promise.all([
    latestPrices(ctx.cms, quoteSymbol === null ? [] : [quoteSymbol]),
    getSettings(ctx.cms),
    ctx.cms.read(TEMPLATES_QUERY),
    listTags(ctx.cms),
  ])
  const detail = shapeResearchDetail(
    id,
    doc,
    quoteSymbol === null ? undefined : prices.get(quoteSymbol),
    settings.ledgerUpsideBasis,
    { staleAfterMinutes: settings.priceStaleAfterMinutes, now },
  )
  const [alerts, timeline] = await Promise.all([
    readAlertBoard(
      ctx.cms,
      { field: 'research', id },
      now,
      {
        hasSymbol: quoteSymbol !== null,
        quoteCurrency: detail.quote?.currency ?? null,
        quotePrice: detail.quote === null ? null : detail.quote.price,
        hasZone: detail.buyZone !== null,
        zoneCurrency: detail.buyZone?.currency ?? null,
      },
      watchBlockedBecause(quoteSymbol !== null),
    ),
    readRevisionTimeline(ctx.cms, {
      id,
      ownerId: asRelationId(doc['owner']),
      quoteSymbol,
      currency: detail.valuation.currency ?? '',
      settings,
      withPrices: settings.anchoringFlagEnabled,
      // A note is worth showing without it.
    }).catch((error: unknown) => {
      log('warn', 'the values of a note could not be read', { detail: describeError(error) })
      return null
    }),
  ])
  // The phone lists the values. The prices only serve to tell whether they followed the market.
  const { prices: _prices, ...revised } = timeline ?? {}
  return mobileJson({
    ...detail,
    ...(timeline === null ? {} : { timeline: revised }),
    updatedAt: asText(doc['updatedAt']),
    checklistTemplateId: asRelationId(doc['checklistTemplate']),
    rawMethod: asText(asRecord(doc['intrinsicValue'])?.['method']),
    alerts: {
      ...alerts,
      hasZone: detail.buyZone !== null,
      unwatched: quoteSymbol === null ? 'no-symbol' : null,
      currency: detail.quote?.currency ?? detail.valuation.currency ?? settings.baseCurrency,
      price: detail.quote === null ? null : detail.quote.price,
    },
    templates: docsOf(templatesBody).map((tpl) => ({
      id: asNumber(tpl['id']) ?? 0,
      name: asText(tpl['name']) ?? '',
      items: tpl['items'] ?? [],
    })),
    allTags: readSettingsTags(tags),
    timeZone: settings.timeZone,
    today: todayIso(settings.timeZone),
  })
}

/** The member's methodology: every document, or one of them with the versions it had. */
async function handleMethodology(ctx: AuthedContext, id: string | undefined): Promise<Response> {
  const { method } = ctx.request
  if (id === undefined && method === 'GET') {
    const [documents, { timeZone }] = await Promise.all([
      listPolicies(ctx.cms),
      getSettings(ctx.cms),
    ])
    return mobileJson({ documents, timeZone })
  }
  if (id === undefined && method === 'POST') {
    const body = await readJsonBody(ctx.request)
    const written = await (body?.['start'] === 'blank' ? createBlank : createFromSkeleton)(ctx.cms)
    return written.ok
      ? mobileJson({ id: written.id }, CREATED)
      : mobileJson(refusalBody(written.failure), BAD_REQUEST)
  }
  if (id === undefined || !NUMERIC_ID.test(id)) {
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  if (method === 'GET') {
    const document = toPolicy(asRecord(await ctx.cms.readMaybe(`/api/policies/${id}?depth=0`)))
    if (document === null) {
      return mobileJson({ code: 'not-found', error: 'Document not found.' }, NOT_FOUND)
    }
    const [versions, { timeZone }] = await Promise.all([
      listVersions(ctx.cms, document),
      getSettings(ctx.cms),
    ])
    return mobileJson({ document, versions, timeZone })
  }
  if (method === 'DELETE') {
    return forwardWrite(ctx, `/api/policies/${id}`, 'DELETE')
  }
  if (method !== 'PATCH') {
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  const body = await readJsonBody(ctx.request)
  return body === null
    ? mobileJson({ error: 'Expected a JSON object.' }, BAD_REQUEST)
    : forwardWrite(ctx, `/api/policies/${id}`, 'PATCH', body)
}

async function handleHoldingAlerts(ctx: AuthedContext, id: string): Promise<Response> {
  const [doc, settings] = await Promise.all([
    ctx.cms.readMaybe(`/api/holdings/${id}?depth=0`).then(asRecord),
    getSettings(ctx.cms),
  ])
  if (doc === null) {
    return mobileJson({ code: 'not-found', error: 'Holding not found.' }, NOT_FOUND)
  }
  const { board, currency, price } = await readHoldingAlerts(ctx.cms, id, doc)
  const unwatched = holdingUnwatched(doc)
  return mobileJson({
    name: asText(doc['name']) ?? '',
    alerts: {
      rows: board.rows,
      hasZone: false,
      // The apps installed before 2027 have no words for a delisted holding. Newer ones read `delisted`.
      unwatched: unwatched === 'delisted' ? 'no-feed' : unwatched,
      delisted: unwatched === 'delisted',
      currency: currency ?? settings.baseCurrency,
      price,
    },
    timeZone: settings.timeZone,
  })
}

const TRANSACTIONS_SHOWN = 200

async function handleHoldingTransactions(ctx: AuthedContext, id: string): Promise<Response> {
  const found = await readHoldingTransactions(ctx.cms, id)
  if (found === null || found.holding.kind === LIABILITY_KIND) {
    return mobileJson({ code: 'not-found', error: 'Holding not found.' }, NOT_FOUND)
  }
  const { holding, entries, currency, today, read, indexes, splits, dividends } = found
  // The phone opens an entry from the list of every holding, which can be older than these.
  const wanted = ctx.url.searchParams.get('entry')
  return mobileJson({
    name: holding.name,
    currency,
    byHand: holding.valuation === 'manual',
    value: holding.manualValue,
    updatedAt: holding.updatedAt,
    splits,
    dividends,
    today,
    read,
    indexes,
    entries: entries.filter(
      (entry, index) => index < TRANSACTIONS_SHOWN || String(entry.id) === wanted,
    ),
    count: entries.length,
  })
}

/** Dates the hand-written value now, by this clock: the phone's own may run behind the trade's. */
async function handleValueConfirm(ctx: AuthedContext, id: string): Promise<Response> {
  const path = `/api/holdings/${id}`
  const holding = asRecord(await ctx.cms.readMaybe(`${path}?depth=0`))
  const value = asRecord(holding?.['manualValue'])
  return value === null
    ? mobileJson({ code: 'not-found', error: 'Holding not found.' }, NOT_FOUND)
    : forwardWrite(ctx, path, 'PATCH', {
        manualValue: { ...value, asOf: new Date().toISOString() },
      })
}

/** A trade changes its holding, so a repeated one must be found, never written over. */
async function recordTransaction(
  ctx: AuthedContext,
  body: Record<string, unknown>,
): Promise<Response> {
  const saved = await recordOnce(ctx.cms, body)
  return saved.ok
    ? mobileJson({ doc: saved.value }, CREATED)
    : mobileJson(refusalBody(saved.failure), BAD_REQUEST)
}

const SPLIT_ANSWERS = { applied: 'split-apply', kept: 'split-keep' } as const

/** What the member says about a stock split. Taking an answer back needs the website. */
async function handleSplitAnswer(ctx: AuthedContext, id: string): Promise<Response> {
  const { splitAt, answer, quantity } = (await readJsonBody(ctx.request)) ?? {}
  if (
    typeof splitAt !== 'string' ||
    typeof quantity !== 'number' ||
    (answer !== 'applied' && answer !== 'kept')
  ) {
    return mobileJson(
      { error: 'Send the time of the split, the quantity shown and an answer.' },
      BAD_REQUEST,
    )
  }
  const answered = await answerSplit(ctx.cms, id, splitAt, SPLIT_ANSWERS[answer], quantity)
  if (answered.ok) {
    return mobileJson({ ok: true }, OK)
  }
  return 'reason' in answered
    ? mobileJson(
        { code: `split-${answered.reason}`, error: SPLIT_REFUSAL_MESSAGE[answered.reason] },
        BAD_REQUEST,
      )
    : mobileJson(refusalBody(answered.failure), BAD_REQUEST)
}

async function handleResearchUpdateLog(ctx: AuthedContext, id: string): Promise<Response> {
  const body = await readJsonBody(ctx.request)
  const note = typeof body?.['note'] === 'string' ? body['note'].trim() : ''
  const date = typeof body?.['date'] === 'string' ? body['date'].trim() : ''
  const priceAtUpdate =
    typeof body?.['priceAtUpdate'] === 'number' && Number.isFinite(body['priceAtUpdate'])
      ? body['priceAtUpdate']
      : null
  if (note === '') {
    return mobileJson({ error: 'Write a short update note.' }, BAD_REQUEST)
  }
  const isoDate = date === '' ? new Date().toISOString() : `${date.slice(0, 10)}T00:00:00.000Z`
  const append = async (attempts: number): Promise<Response> => {
    const existing = asRecord(await ctx.cms.readMaybe(`/api/research/${id}?depth=0`))
    if (existing === null) {
      return mobileJson({ code: 'not-found', error: 'Research note not found.' }, NOT_FOUND)
    }
    const previous = Array.isArray(existing['updates']) ? existing['updates'] : []
    const response = await forwardWrite(
      ctx,
      `/api/research/${id}`,
      'PATCH',
      { updates: [...previous, { date: isoDate, note, priceAtUpdate }] },
      asText(existing['updatedAt']),
    )
    return response.status === CONFLICT && attempts > 1 ? append(attempts - 1) : response
  }
  // The save replaces the whole log, so it is refused over a note that changed since it was read.
  // Adding an entry conflicts with nothing the member saw, so it is read and added again.
  return append(LOG_ATTEMPTS)
}

/** The phone sends the name of a file percent-encoded: `raport%20anual.pdf`. */
function sentName(name: string): string {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

async function handleResearchArtifactUpload(ctx: AuthedContext, id: string): Promise<Response> {
  if (oversizeRequest(ctx.request)) {
    return mobileJson({ error: OVERSIZE }, TOO_LARGE)
  }
  let form: FormData
  try {
    form = await ctx.request.formData()
  } catch {
    return mobileJson({ error: 'Invalid multipart upload.' }, BAD_REQUEST)
  }
  const file = form.get('file')
  if (file instanceof File) {
    form.set('file', file, sentName(file.name))
  }
  const refusal = await attachArtifact(ctx.cms, id, form)
  if (refusal !== null) {
    return mobileJson({ error: refusal.message }, refusal.status)
  }
  return mobileJson({ ok: true }, CREATED)
}

/** The form with a list or a file in it, or the refusal of one that cannot be read. */
async function uploadedForm(request: Request): Promise<FormData | Response> {
  if (oversizeRequest(request)) {
    return mobileJson({ code: 'import-too-large', error: OVERSIZE }, TOO_LARGE)
  }
  try {
    return await request.formData()
  } catch {
    return mobileJson({ error: 'Invalid multipart upload.' }, BAD_REQUEST)
  }
}

/** One step of an import: `read` takes the form and answers with what the phone shows next. */
async function handleImport(
  ctx: AuthedContext,
  read: (form: FormData) => Promise<HistoryImportAnswer | HoldingsImportAnswer | FormFailure>,
): Promise<Response> {
  const form = await uploadedForm(ctx.request)
  if (form instanceof Response) {
    return form
  }
  const answer = await read(form)
  return 'state' in answer
    ? mobileJson(answer)
    : mobileJson({ code: answer.code, error: answer.message }, BAD_REQUEST)
}

function handleHistoryImport(ctx: AuthedContext): Promise<Response> {
  // A save goes in parts. One that gets no answer must not hide that the parts before it were saved.
  const cms = {
    ...ctx.cms,
    fetch: async (path: string, init?: RequestInit) => {
      try {
        return await ctx.cms.fetch(path, init)
      } catch (error) {
        if (error instanceof MobileApiError && error.code === 'unavailable') {
          return new Response(null, { status: error.status })
        }
        throw error
      }
    },
  }
  return handleImport(ctx, (form) =>
    importHistoryData(
      cms,
      form,
      () => ctx.background.waitUntil(refreshAfterSave(ctx.env, ctx.user.id)),
      symbolFinder(ctx.env, ctx.request, ctx.user),
    ),
  )
}

const handleHoldingsImport = (ctx: AuthedContext): Promise<Response> =>
  handleImport(ctx, (form) =>
    importHoldingsData(
      ctx.cms,
      form,
      () => ctx.background.waitUntil(refreshAfterSave(ctx.env, ctx.user.id)),
      symbolFinder(ctx.env, ctx.request, ctx.user),
    ),
  )

function artifactFilePath(doc: Record<string, unknown>, origin: string): string | null {
  const url = asText(doc['url'])
  if (url !== null) {
    if (url.startsWith('/')) {
      return url
    }
    try {
      const parsed = new URL(url)
      return parsed.origin === origin ? `${parsed.pathname}${parsed.search}` : null
    } catch {
      return null
    }
  }
  const filename = asText(doc['filename'])
  return filename === null ? null : `/api/artifacts/file/${encodeURIComponent(filename)}`
}

async function handleArtifactFileDownload(ctx: AuthedContext, id: string): Promise<Response> {
  const doc = asRecord(await ctx.cms.readMaybe(`/api/artifacts/${id}?depth=0`))
  if (doc === null) {
    return mobileJson({ code: 'not-found', error: 'Document not found.' }, NOT_FOUND)
  }
  const path = artifactFilePath(doc, cmsOrigin(ctx.env))
  if (path === null) {
    return mobileJson({ code: 'not-found', error: 'Document not found.' }, NOT_FOUND)
  }
  const fileResponse = await ctx.cms.fetch(path)
  if (fileResponse.status === FORBIDDEN) {
    return mobileJson({ error: 'Forbidden.' }, FORBIDDEN)
  }
  if (fileResponse.status === NOT_FOUND) {
    return mobileJson({ code: 'not-found', error: 'Document not found.' }, NOT_FOUND)
  }
  if (!fileResponse.ok || fileResponse.body === null) {
    return mobileJson(
      { code: 'unavailable', error: 'The document could not be read. Try again in a moment.' },
      BAD_GATEWAY,
    )
  }
  const filename = artifactName(doc, id)
  const ascii = filename.replaceAll(/[^\x20-\x7E]/g, '_').replaceAll(/["\\]/g, '_')
  const mime =
    asText(doc['mimeType']) ??
    fileResponse.headers.get('Content-Type') ??
    'application/octet-stream'
  const headers = new Headers()
  headers.set('Content-Type', mime)
  const length = fileResponse.headers.get('Content-Length')
  if (length !== null) {
    headers.set('Content-Length', length)
  }
  headers.set(
    'Content-Disposition',
    `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
  )
  headers.set('Cache-Control', 'private, no-store')
  headers.set('X-Content-Type-Options', 'nosniff')
  return new Response(fileResponse.body, { status: OK, headers })
}

/** More than a phone schedules at once, so that it always has enough. */
const REMINDER_LIMIT = 30

async function handleCalendarGet(ctx: AuthedContext): Promise<Response> {
  const settings = await getSettings(ctx.cms)
  const now = new Date(startOfDayIn(new Date(), settings.timeZone))
  const ref = parseMonth(ctx.url.searchParams.get('month'), now)
  const type = parseType(ctx.url.searchParams.get('type'))
  const start = new Date(Date.UTC(ref.year, ref.month, 1)).toISOString()
  const end = new Date(Date.UTC(ref.year, ref.month + 1, 1)).toISOString()
  const typed = type === null ? {} : { 'where[type][equals]': type }

  // The phone keeps its reminders from the view it opens with, not from a month or a type.
  const remind = !(ctx.url.searchParams.has('month') || ctx.url.searchParams.has('type'))

  const [gridBody, upcomingBody, openBody, countBody, subjects, expected] = await Promise.all([
    readMonthEvents(ctx.cms, { start, end }, typed),
    ctx.cms.read(
      `/api/events?${query({
        depth: '1',
        sort: 'date',
        limit: String(UPCOMING_LIMIT * 3),
        'where[date][greater_than_equal]': now.toISOString(),
        ...typed,
      })}`,
    ),
    remind
      ? ctx.cms.read(
          `/api/events?${query({
            depth: '1',
            sort: 'date',
            limit: String(REMINDER_LIMIT),
            'where[date][greater_than_equal]': now.toISOString(),
            'where[done][not_equals]': 'true',
          })}`,
        )
      : null,
    ctx.cms.read(`/api/events?${query({ depth: '0', limit: '1' })}`),
    eventSubjects(ctx.cms),
    remind ? readExpectedDividends(ctx.cms, isoDay(now)) : null,
  ])

  const shaped = shapeCalendar({
    ref,
    type,
    now,
    gridBody,
    upcomingBody,
    totalCount: asNumber(asRecord(countBody)?.['totalDocs']) ?? 0,
  })
  return mobileJson({
    ...shaped,
    monthEvents: docsOf(gridBody),
    // Every event the phone can remind of, where `upcoming` is only the first few to show.
    ...(remind ? { reminders: readEvents(openBody), expected } : {}),
    subjects,
    timeZone: settings.timeZone,
  })
}

async function handleEventGet(ctx: AuthedContext, id: string): Promise<Response> {
  const doc = asRecord(await ctx.cms.readMaybe(`/api/events/${id}?depth=0`))
  if (doc === null) {
    return mobileJson({ code: 'not-found', error: 'Event not found.' }, NOT_FOUND)
  }
  const rawDate = asText(doc['date'])
  return mobileJson({
    id: asNumber(doc['id']) ?? Number(id),
    title: asText(doc['title']) ?? '',
    date: rawDate ? rawDate.slice(0, 10) : '',
    type: asText(doc['type']) ?? 'custom',
    done: doc['done'] === true,
    notes: asText(doc['notes']),
    repeats: eventRepeatOf(doc['repeats']),
    holdingId: asRelationId(doc['holding']),
    researchId: asRelationId(doc['research']),
    updatedAt: asText(doc['updatedAt']),
  })
}

/** The platforms whose keys the price worker holds. Elsewhere the app offers no phone alerts. */
const pushPlatformsOf = (env: Env): readonly PushPlatform[] =>
  (env.PUSH_PLATFORMS ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(isPushPlatform)

async function handlePushDevice(ctx: AuthedContext, action?: string): Promise<Response> {
  const body = await readJsonBody(ctx.request)
  if (action === 'forget') {
    return forwardWrite(ctx, '/api/push-devices/forget', 'POST', { token: body?.['token'] })
  }
  const device = readPushDevice(body)
  return device === null
    ? mobileJson({ error: 'Invalid phone.' }, BAD_REQUEST)
    : forwardWrite(ctx, '/api/push-devices/register', 'POST', { ...device })
}

async function handleSettingsGet(ctx: AuthedContext): Promise<Response> {
  const now = new Date()
  const [mine, tagDocs, keyPage, usagePage] = await Promise.all([
    ctx.cms.read('/api/user-settings/mine'),
    listTags(ctx.cms),
    ctx.cms.read(API_KEYS_QUERY),
    ctx.cms.read(apiKeyUsageQuery(now)),
  ])
  const settings = readSettings(mine)
  return mobileJson({
    user: ctx.user,
    settings,
    pushPlatforms: pushPlatformsOf(ctx.env),
    tags: readSettingsTags(tagDocs),
    apiKeys: apiKeySection(keyPage, usagePage, ctx.user.plan, now),
    mcpUrl: MCP_URL,
  })
}

async function handleSettingsPatch(ctx: AuthedContext): Promise<Response> {
  const body = await readJsonBody(ctx.request)
  if (body === null) {
    return mobileJson({ error: 'Invalid settings payload.' }, BAD_REQUEST)
  }
  const current = readSettings(await ctx.cms.read('/api/user-settings/mine'))
  if (current.id === null) {
    return mobileJson({ error: 'Valuation settings are not provisioned yet.' }, BAD_REQUEST)
  }
  const saved = await forwardWrite(ctx, `/api/user-settings/${current.id}`, 'PATCH', body)
  const currency = body['baseCurrency']
  return refreshedAfter(ctx, saved, currency !== undefined && currency !== current.baseCurrency)
}

async function handleExport(ctx: AuthedContext): Promise<Response> {
  if (ctx.request.method !== 'POST') {
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  const allowed = await withinRateLimit({
    binding: 'EXPORT_LIMITER',
    key: `export:${ctx.user.id}`,
    limiter: ctx.env.EXPORT_LIMITER,
    log,
  })
  if (!allowed) {
    return mobileJson(
      { code: 'export-busy', error: 'One export at a time. Wait a minute and try again.' },
      TOO_MANY_REQUESTS,
    )
  }
  const [archive, settings] = await Promise.all([
    ctx.cms.fetch('/api/users/export'),
    getSettings(ctx.cms),
  ])
  if (!archive.ok || archive.body === null) {
    return mobileJson(
      { code: 'export-failed', error: 'The export archive could not be built.' },
      BAD_GATEWAY,
    )
  }
  const day = todayIso(settings.timeZone)
  return new Response(archive.body, {
    headers: {
      'Cache-Control': 'private, no-store, max-age=0',
      'Content-Disposition': `attachment; filename="portofoliu-${day}.zip"`,
      'Content-Type': 'application/zip',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

async function handleDeleteMembership(ctx: AuthedContext): Promise<Response> {
  if (ctx.request.method !== 'POST') {
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  const body = await readJsonBody(ctx.request)
  const confirmEmail = typeof body?.['confirmEmail'] === 'string' ? body['confirmEmail'].trim() : ''
  const currentPassword =
    typeof body?.['currentPassword'] === 'string' ? body['currentPassword'] : ''
  if (confirmEmail.toLowerCase() !== ctx.user.email.trim().toLowerCase()) {
    return mobileJson(
      {
        code: 'confirm-email',
        error: 'Type the email address you sign in with to confirm.',
        fields: { confirmEmail: 'That does not match your sign-in email.' },
      },
      BAD_REQUEST,
    )
  }
  const requirePassword = ctx.user.hasPassword !== false
  let socialReauth: { readonly provider: 'apple'; readonly subject: string } | undefined
  if (requirePassword) {
    if (currentPassword === '') {
      return mobileJson(
        {
          code: 'confirm-password',
          error: 'Type your current password to confirm.',
          fields: { currentPassword: 'Type the password you use now.' },
        },
        BAD_REQUEST,
      )
    }
  } else {
    const appleToken =
      typeof body?.['appleIdentityToken'] === 'string' ? body['appleIdentityToken'].trim() : ''
    const appleNonce =
      typeof body?.['appleRawNonce'] === 'string' ? body['appleRawNonce'].trim() : ''
    if (appleToken !== '' && appleNonce !== '') {
      const verified = await verifyAppleNativeSignIn(ctx.env, {
        identityToken: appleToken,
        rawNonce: appleNonce,
      })
      if (verified !== null) {
        socialReauth = { provider: 'apple', subject: verified.verified.sub }
      }
    }
  }
  const response = await ctx.cms.fetch('/api/users/delete-membership', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      requirePassword
        ? { currentPassword }
        : { currentPassword: '', ...(socialReauth === undefined ? {} : { socialReauth }) },
    ),
  })
  if (!response.ok) {
    const cloned = asRecord(
      await response
        .clone()
        .json()
        .catch(() => null),
    )
    const code = typeof cloned?.['code'] === 'string' ? cloned['code'] : null
    const failure = await readFailure(
      response,
      requirePassword
        ? 'Your membership was not deleted. Check your password and try again.'
        : 'Sign in again with Apple or Google to confirm deleting your membership.',
    )
    return mobileJson(
      {
        ...(code === null ? {} : { code }),
        error: failureText(failure, 'Your membership was not deleted.'),
        fields: failure.fields,
      },
      response.status === 400 ? BAD_REQUEST : response.status,
    )
  }
  const deletedBody = asRecord(await response.json().catch(() => null))
  const rawTokens = deletedBody?.['appleRevocationTokens']
  if (Array.isArray(rawTokens)) {
    const tokens = rawTokens.filter((entry): entry is string => typeof entry === 'string')
    await revokeAppleTokens(ctx.env, tokens)
  }
  return mobileJson({ ok: true }, OK)
}

/**
 * A create the phone may send twice, because the answer to the first was lost. The request id
 * finds the row that one made. The body is written over it, since the member may have changed a
 * field before trying again.
 */
async function createOnce(
  ctx: AuthedContext,
  slug: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const { requestId, ...values } = body
  const create = () => forwardWrite(ctx, `/api/${slug}`, 'POST', body)
  if (typeof requestId !== 'string') {
    return create()
  }
  const overEarlier = async (): Promise<Response | null> => {
    const path = `/api/${slug}?${query({ 'where[requestId][equals]': requestId, limit: '1', depth: '0' })}`
    const [earlier] = docsOf(await ctx.cms.read(path))
    const id = earlier?.['id']
    return typeof id === 'number' ? forwardWrite(ctx, `/api/${slug}/${id}`, 'PATCH', values) : null
  }
  const saved = await overEarlier()
  if (saved !== null) {
    return saved
  }
  const response = await create()
  // Two attempts at once: the slower breaks the unique index, and the row is there by then.
  return response.ok ? response : ((await overEarlier().catch(() => null)) ?? response)
}

/**
 * Whether a save can leave a symbol without a price. The phone sends the changed fields of a
 * record it opened, so a symbol here is a new one, and a holding without a closing day reopened.
 */
const needsPrices = (slug: string, body: Record<string, unknown>): boolean =>
  slug === 'research'
    ? asText(body['quoteSymbol']) !== null
    : slug === 'holdings' &&
      (asText(body['symbol']) !== null ||
        body['valuation'] === 'price-feed' ||
        body['closedAt'] === null)

/** The answer to a save, with a price refresh behind it when the save calls for one. */
function refreshedAfter(ctx: AuthedContext, saved: Response, needed: boolean): Response {
  if (saved.ok && needed) {
    ctx.background.waitUntil(refreshAfterSave(ctx.env, ctx.user.id))
  }
  return saved
}

async function handleCollection(
  ctx: AuthedContext,
  slug: 'accounts' | 'holdings' | 'research' | 'events' | 'alerts' | 'transactions' | 'api-keys',
  id: string | undefined,
): Promise<Response> {
  if (id !== undefined && !NUMERIC_ID.test(id)) {
    return mobileJson({ error: 'Invalid record id.' }, BAD_REQUEST)
  }
  const method = ctx.request.method
  if (id === undefined) {
    if (method === 'POST' && slug !== 'api-keys') {
      const body = await readJsonBody(ctx.request)
      if (body === null) {
        return mobileJson({ error: 'Expected a JSON object.' }, BAD_REQUEST)
      }
      if (slug === 'transactions') {
        return recordTransaction(ctx, body)
      }
      const created = await createOnce(ctx, slug, body)
      const language = askedLanguage(ctx.request)
      if (slug === 'alerts' && created.ok && language !== null) {
        // The alert is saved, whatever becomes of this.
        await keepEmailLanguage(ctx.cms, language).catch(() => undefined)
      }
      return refreshedAfter(ctx, created, needsPrices(slug, body))
    }
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  if (method === 'PATCH' && slug !== 'api-keys') {
    const body = await readJsonBody(ctx.request)
    if (body === null) {
      return mobileJson({ error: 'Expected a JSON object.' }, BAD_REQUEST)
    }
    const saved = await forwardWrite(ctx, `/api/${slug}/${id}`, 'PATCH', body)
    return refreshedAfter(ctx, saved, needsPrices(slug, body))
  }
  if (method === 'DELETE') {
    return forwardWrite(ctx, `/api/${slug}/${id}`, 'DELETE')
  }
  return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
}

async function dispatchAuthed(ctx: AuthedContext, segments: readonly string[]): Promise<Response> {
  const [head = '', second, third] = segments
  const method = ctx.request.method

  if (head === 'auth') {
    if (second === 'me' && method === 'GET') {
      return mobileJson({ user: ctx.user }, OK)
    }
    if (second === 'refresh') {
      return handleRefresh(ctx)
    }
    if (second === 'logout') {
      return handleLogout(ctx)
    }
    return mobileJson({ error: 'Not found.' }, NOT_FOUND)
  }

  if (head === 'dashboard' && second === undefined && method === 'GET') {
    return handleDashboard(ctx)
  }
  if (head === 'return' && second === undefined && method === 'GET') {
    return mobileJson(await readWholeReturn(ctx.cms, { scope: accountAsked(ctx) }))
  }
  if (head === 'return' && second === 'over-time' && third === undefined && method === 'GET') {
    const { overTime } = await readWholeReturn(ctx.cms, {
      scope: accountAsked(ctx),
      overTime: true,
    })
    return mobileJson({ overTime: shownOverTime(overTime, ctx.url.searchParams) })
  }
  if (head === 'summary' && second === undefined && method === 'GET') {
    const period = summaryPeriodOf(ctx.url.searchParams.get('period'))
    return mobileJson(await readPeriodSummary(ctx.cms, period, new Date()))
  }
  if (head === 'activity' && second === undefined && method === 'GET') {
    const { searchParams } = ctx.url
    return mobileJson(
      await readAllTransactions(ctx.cms, searchParams.has('all'), activityFilterOf(searchParams)),
    )
  }
  if (head === 'exposure' && second === undefined && method === 'GET') {
    return handleExposure(ctx)
  }
  if (head === 'instruments' && second === undefined && method === 'GET') {
    const typed = ctx.url.searchParams.get('q') ?? ''
    const { status, body } = await searchInstruments(
      ctx.env,
      ctx.user.id,
      typed,
      ctx.request.signal,
    )
    return mobileJson(body, status)
  }
  if (head === 'refresh-prices' && second === undefined && method === 'POST') {
    const result = await refreshPrices(ctx.env, ctx.user.id)
    return mobileJson(result, result.state === 'failed' ? BAD_REQUEST : OK)
  }
  if (head === 'alerts' && second === 'acknowledge' && method === 'POST') {
    const body = await readJsonBody(ctx.request)
    const given = Array.isArray(body?.['ids']) ? body['ids'] : [body?.['id']]
    const ids = given.map((id) =>
      typeof id === 'number' || typeof id === 'string' ? String(id) : '',
    )
    if (
      ids.length === 0 ||
      ids.length > IN_VALUES_PER_QUERY ||
      !ids.every((id) => NUMERIC_ID.test(id))
    ) {
      return mobileJson({ error: 'Invalid alert event id.' }, BAD_REQUEST)
    }
    const [only] = ids
    const cleared = { acknowledgedAt: new Date().toISOString() }
    if (ids.length === 1) {
      return forwardWrite(ctx, `/api/alert-events/${only}`, 'PATCH', cleared)
    }
    const saved = await forwardWrite(ctx, alertEventsPath(ids), 'PATCH', cleared)
    // Each row is saved on its own, and the CMS does not say in words which ones were not.
    return saved.status === BAD_REQUEST
      ? mobileJson({ code: 'alerts-left', error: 'Some alerts were not cleared.' }, BAD_REQUEST)
      : saved
  }
  if (head === 'alerts' && second === undefined && method === 'GET') {
    return mobileJson(await readAlertsPage(ctx.cms, new Date()))
  }
  if (head === 'holdings') {
    if (second === undefined && method === 'GET') {
      return handleHoldingsGet(ctx)
    }
    if (second !== undefined && NUMERIC_ID.test(second)) {
      if (third === 'alerts' && method === 'GET') {
        return handleHoldingAlerts(ctx, second)
      }
      if (third === 'transactions' && method === 'GET') {
        return handleHoldingTransactions(ctx, second)
      }
      if (third === 'confirm-value' && method === 'POST') {
        return handleValueConfirm(ctx, second)
      }
      if (third === 'split' && method === 'POST') {
        return handleSplitAnswer(ctx, second)
      }
      if (third === 'skip-dividend' && method === 'POST') {
        return handleDividendSkip(ctx, second)
      }
      if (third === 'exposure' && method === 'GET') {
        return handleHoldingExposure(ctx, second)
      }
      if (third === 'exposure' && method === 'POST') {
        return handleExposureSave(ctx, second)
      }
      if (third === 'fund-file' && method === 'POST') {
        return handleFundFile(ctx)
      }
    }
    if (second === 'import' && method === 'POST') {
      return handleHoldingsImport(ctx)
    }
    return handleCollection(ctx, 'holdings', second)
  }
  if (head === 'accounts') {
    if (second === undefined && method === 'GET') {
      return mobileJson({ accounts: await listAccounts(ctx.cms) }, OK)
    }
    if (method === 'GET') {
      const scope = scopeOf(second)
      const figures = scope === null ? null : await readAccountFigures(ctx.cms, scope)
      return figures === null
        ? mobileJson({ code: 'not-found', error: 'Account not found.' }, NOT_FOUND)
        : mobileJson(figures)
    }
    return handleCollection(ctx, 'accounts', second)
  }
  if (head === 'research') {
    if (second === undefined && method === 'GET') {
      return handleResearchList(ctx)
    }
    if (second !== undefined && NUMERIC_ID.test(second)) {
      if (third === undefined && method === 'GET') {
        return handleResearchDetail(ctx, second)
      }
      if (third === 'confirm-zone' && method === 'POST') {
        const doc = asRecord(await ctx.cms.readMaybe(`/api/research/${second}?depth=0`))
        if (doc === null) {
          return mobileJson({ code: 'not-found', error: 'Research note not found.' }, NOT_FOUND)
        }
        const refused = await confirmBuyZoneDoc(ctx.cms, second, doc)
        return refused === null
          ? mobileJson({ ok: true }, OK)
          : mobileJson({ error: refused }, BAD_REQUEST)
      }
      if (third === 'updates' && method === 'POST') {
        return handleResearchUpdateLog(ctx, second)
      }
      if (third === 'artifacts' && method === 'POST') {
        return handleResearchArtifactUpload(ctx, second)
      }
    }
    return handleCollection(ctx, 'research', second)
  }
  if (head === 'methodology' && third === undefined) {
    return handleMethodology(ctx, second)
  }
  if (head === 'artifacts' && second !== undefined && NUMERIC_ID.test(second)) {
    if (third === 'file' && method === 'GET') {
      return handleArtifactFileDownload(ctx, second)
    }
    if (third === undefined && method === 'DELETE') {
      return forwardWrite(ctx, `/api/artifacts/${second}`, 'DELETE')
    }
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  if (head === 'alerts') {
    return handleCollection(ctx, 'alerts', second)
  }
  if (head === 'transactions' && second === 'import' && method === 'POST') {
    return handleHistoryImport(ctx)
  }
  if (head === 'transactions') {
    return handleCollection(ctx, 'transactions', second)
  }
  if (head === 'calendar' && second === undefined && method === 'GET') {
    return handleCalendarGet(ctx)
  }
  if (head === 'events') {
    if (second !== undefined && NUMERIC_ID.test(second) && method === 'GET') {
      return handleEventGet(ctx, second)
    }
    return handleCollection(ctx, 'events', second)
  }
  if (head === 'settings' && second === undefined) {
    if (method === 'GET') {
      return handleSettingsGet(ctx)
    }
    if (method === 'PATCH') {
      return handleSettingsPatch(ctx)
    }
    return mobileJson({ error: 'Method not allowed.' }, METHOD_NOT_ALLOWED)
  }
  if (
    head === 'push-device' &&
    (second === undefined || second === 'forget') &&
    method === 'POST'
  ) {
    return handlePushDevice(ctx, second)
  }
  if (head === 'api-keys') {
    return handleCollection(ctx, 'api-keys', second)
  }
  if (head === 'export' && second === undefined) {
    return handleExport(ctx)
  }
  if (head === 'delete-membership' && second === undefined) {
    return handleDeleteMembership(ctx)
  }
  return mobileJson({ error: 'Not found.' }, NOT_FOUND)
}

export async function handleMobileApi(
  env: Env,
  request: Request,
  splat: string,
  background: ExecutionContext,
): Promise<Response> {
  const segments = splat.split('/').filter(Boolean)
  if (segments[0] === 'auth' && segments.length === 2) {
    if (segments[1] === 'login') {
      return handleLogin(env, request)
    }
    if (segments[1] === 'two-step') {
      return handleSecondStep(env, request)
    }
    if (segments[1] === 'exchange') {
      return handleExchange(env, request)
    }
    if (segments[1] === 'providers') {
      return handleAuthProviders(env, request)
    }
    if (segments[1] === 'apple') {
      return handleAppleNativeLogin(env, request)
    }
  }

  const token = bearerTokenOf(request)
  if (token === null) {
    return mobileJson({ error: 'Sign in to continue.' }, UNAUTHORIZED)
  }
  const state = await verifyMobileUser(env, token)
  if (state.kind !== 'user') {
    return authFailureResponse(state)
  }

  try {
    return await dispatchAuthed(
      {
        env,
        request,
        token,
        background,
        user: state.user,
        cms: cmsReaderForToken(env, token),
        url: new URL(request.url),
      },
      segments,
    )
  } catch (error) {
    if (error instanceof MobileApiError) {
      return mobileJson(
        error.code === null ? { error: error.message } : { code: error.code, error: error.message },
        error.status,
      )
    }
    log('error', 'mobile api error', { path: splat, detail: String(error) })
    return mobileJson(
      { code: 'server-error', error: 'Something went wrong on our side. Try again.' },
      BAD_GATEWAY,
    )
  }
}
