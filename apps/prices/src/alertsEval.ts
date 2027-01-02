import {
  alertSubjectPath,
  describeError,
  firedText,
  type LabelLocale,
  type NetWorthPrice,
  WEB_ORIGIN,
} from '@portfolio/shared'
import {
  type AlertCursor,
  alertCursorKey,
  isAlertCursorKey,
  type TenantCursors,
} from './alertCursor'
import type { PendingFiring } from './alertRetry'
import { evaluateAlert, type Firing, type PricePoint, type Reading } from './alertRules'
import { type CmsClient, CmsError } from './cms'
import type { AlertDoc } from './cmsAlerts'
import type { BuyZone, HoldingDoc, PriceDoc, ResearchDoc } from './cmsTypes'
import { type AlertMail, sendMemberMail } from './mail'
import { pushConfigured, pushFirings } from './push'
import { isSplitSuppressed } from './splitJumps'

interface Subject {
  readonly symbol: string
  readonly zone: BuyZone | null
}

interface SubjectSource {
  readonly research: ReadonlyMap<number, ResearchDoc>
  readonly holdings: ReadonlyMap<number, HoldingDoc>
}

interface AlertStageInput {
  readonly cms: CmsClient
  readonly owner: number
  readonly ownerEmail: string | null
  readonly emailLanguage?: LabelLocale
  readonly alerts: readonly AlertDoc[]
  readonly research: ReadonlyMap<number, ResearchDoc>
  readonly holdings: ReadonlyMap<number, HoldingDoc>
  readonly prices: ReadonlyMap<string, NetWorthPrice>
  readonly previous: ReadonlyMap<string, PriceDoc>
  readonly closes: ReadonlyMap<string, PriceDoc>
  readonly researchReadable?: boolean
  readonly closesReadable?: boolean
  readonly cursors?: TenantCursors
  readonly splits?: ReadonlyMap<string, string>
  readonly retries: readonly PendingFiring[]
  readonly now: Date
}

interface AlertStageResult {
  readonly evaluated: number
  readonly fired: number
  readonly mailed: boolean
  /** Phones that got the alerts. */
  readonly pushed: number
  readonly errors: readonly string[]
  readonly pending: readonly PendingFiring[]
  readonly cursors: TenantCursors
  readonly baselineCursors: TenantCursors
}

interface PruneOutcome {
  readonly deleted: number
  readonly errors: readonly string[]
}

const EMPTY_CURSORS: TenantCursors = new Map()

const EMPTY_SPLITS: ReadonlyMap<string, string> = new Map()

const NOTHING: AlertStageResult = {
  evaluated: 0,
  fired: 0,
  mailed: false,
  pushed: 0,
  errors: [],
  pending: [],
  cursors: EMPTY_CURSORS,
  baselineCursors: EMPTY_CURSORS,
}

const BAD_REQUEST = 400

const NOT_FOUND = 404

const ACKNOWLEDGED_EVENT_RETENTION_DAYS = 90

const DAY_MS = 86_400_000

const asPoint = (doc: PriceDoc | undefined): PricePoint | null =>
  doc === undefined ? null : { price: doc.price, currency: doc.currency }

const holdingSymbol = (holding: HoldingDoc | undefined): string | null => {
  const symbol = holding?.symbol?.trim() ?? ''

  return holding === undefined ||
    holding.valuation !== 'price-feed' ||
    holding.lifecycle === 'delisted' ||
    symbol === ''
    ? null
    : symbol
}

const subjectOf = (alert: AlertDoc, source: SubjectSource): Subject | null => {
  if (alert.research !== null) {
    const note = source.research.get(alert.research)

    return note === undefined ? null : { symbol: note.quoteSymbol, zone: note.buyZone }
  }

  if (alert.holding === null) {
    return null
  }

  const symbol = holdingSymbol(source.holdings.get(alert.holding))

  return symbol === null ? null : { symbol, zone: null }
}

const cursorForAlert = (
  alert: AlertDoc,
  symbol: string,
  cursors: TenantCursors,
): AlertCursor | undefined => {
  const byAlert = cursors.get(alertCursorKey(alert.id))

  if (byAlert !== undefined) {
    return byAlert.symbol === undefined || byAlert.symbol === symbol ? byAlert : undefined
  }

  // Legacy R2 objects stored bare symbol keys without a `symbol` field. Fall back once so the
  // deploy transition does not drop an in-flight crossing, then migrate onto `alert:<id>`.
  const legacy = cursors.get(symbol)

  return legacy !== undefined && !isAlertCursorKey(symbol) && legacy.symbol === undefined
    ? legacy
    : undefined
}

const preserveLegacyCursors = (
  target: Map<string, AlertCursor>,
  priorCursors: TenantCursors,
): void => {
  for (const [key, entry] of priorCursors) {
    if (!isAlertCursorKey(key) && entry.symbol === undefined) {
      target.set(key, entry)
    }
  }
}

const effectivePrevious = (
  alert: AlertDoc,
  symbol: string,
  cursors: TenantCursors,
  previous: ReadonlyMap<string, PriceDoc>,
): { readonly point: PricePoint; readonly fetchedAt: string } | null => {
  const cursor = cursorForAlert(alert, symbol, cursors)

  if (cursor !== undefined) {
    return {
      point: { price: cursor.price, currency: cursor.currency },
      fetchedAt: cursor.fetchedAt,
    }
  }

  const stored = previous.get(symbol)

  return stored === undefined
    ? null
    : { point: { price: stored.price, currency: stored.currency }, fetchedAt: stored.fetchedAt }
}

const readingFor = (
  alert: AlertDoc,
  input: AlertStageInput,
  cursors: TenantCursors,
  splits: ReadonlyMap<string, string>,
): Reading | null => {
  const subject = subjectOf(alert, input)
  const price = subject === null ? undefined : input.prices.get(subject.symbol)

  if (subject === null || price === undefined) {
    return null
  }

  const cursor = cursorForAlert(alert, subject.symbol, cursors)

  if (cursor !== undefined) {
    const currentMs = Date.parse(price.fetchedAt)
    const cursorMs = Date.parse(cursor.fetchedAt)

    if (Number.isNaN(currentMs) || (!Number.isNaN(cursorMs) && currentMs < cursorMs)) {
      return null
    }
  }

  const prior = effectivePrevious(alert, subject.symbol, cursors, input.previous)
  const closeDoc = input.closes.get(subject.symbol)

  if (
    isSplitSuppressed(
      alert.rule,
      splits.get(subject.symbol),
      prior === null ? null : prior.fetchedAt,
      closeDoc === undefined ? null : closeDoc.fetchedAt,
    )
  ) {
    return null
  }

  return {
    symbol: subject.symbol,
    price: price.price,
    currency: price.currency,
    previous: prior === null ? null : prior.point,
    close: asPoint(closeDoc),
    zone: subject.zone,
  }
}

const holdBaselineFor = (
  alert: AlertDoc,
  symbol: string,
  priorCursors: TenantCursors,
  previous: ReadonlyMap<string, PriceDoc>,
): AlertCursor | undefined => {
  const prior = cursorForAlert(alert, symbol, priorCursors)

  if (prior !== undefined) {
    return {
      symbol,
      price: prior.price,
      currency: prior.currency,
      fetchedAt: prior.fetchedAt,
    }
  }

  const prev = previous.get(symbol)

  return prev === undefined
    ? undefined
    : { symbol, price: prev.price, currency: prev.currency, fetchedAt: prev.fetchedAt }
}

const baselineCursorsFor = (
  alerts: readonly AlertDoc[],
  source: SubjectSource,
  previous: ReadonlyMap<string, PriceDoc>,
  priorCursors: TenantCursors,
  researchReadable: boolean,
): TenantCursors => {
  const baseline = new Map<string, AlertCursor>()

  let preserveLegacy = false

  for (const alert of alerts) {
    const key = alertCursorKey(alert.id)
    const subject = subjectOf(alert, source)

    if (subject === null) {
      if (!researchReadable && alert.research !== null) {
        const prior = priorCursors.get(key)

        if (prior === undefined) {
          preserveLegacy = true
        } else {
          baseline.set(key, prior)
        }
      }
    } else {
      const held = holdBaselineFor(alert, subject.symbol, priorCursors, previous)

      if (held !== undefined) {
        baseline.set(key, held)
      }
    }
  }

  if (preserveLegacy) {
    preserveLegacyCursors(baseline, priorCursors)
  }

  return baseline
}

const advanceCursors = (
  alerts: readonly AlertDoc[],
  source: SubjectSource,
  observedPrices: ReadonlyMap<string, NetWorthPrice>,
  previous: ReadonlyMap<string, PriceDoc>,
  priorCursors: TenantCursors,
  options: { readonly researchReadable: boolean; readonly closesReadable: boolean },
): TenantCursors => {
  const next = new Map<string, AlertCursor>()
  let preserveLegacy = false

  for (const alert of alerts) {
    const key = alertCursorKey(alert.id)
    const subject = subjectOf(alert, source)

    if (subject === null) {
      if (!options.researchReadable && alert.research !== null) {
        const prior = priorCursors.get(key)

        if (prior === undefined) {
          preserveLegacy = true
        } else {
          next.set(key, prior)
        }
      }
    } else if (alert.rule === 'day-move-exceeds-pct' && !options.closesReadable) {
      const held = holdBaselineFor(alert, subject.symbol, priorCursors, previous)

      if (held !== undefined) {
        next.set(key, held)
      }
    } else {
      const prior = cursorForAlert(alert, subject.symbol, priorCursors)
      const current = observedPrices.get(subject.symbol)

      if (current !== undefined) {
        const priorMs = prior === undefined ? Number.NEGATIVE_INFINITY : Date.parse(prior.fetchedAt)
        const currentMs = Date.parse(current.fetchedAt)

        if (prior === undefined || Number.isNaN(priorMs) || currentMs >= priorMs) {
          next.set(key, {
            symbol: subject.symbol,
            price: current.price,
            currency: current.currency,
            fetchedAt: current.fetchedAt,
          })
        } else {
          next.set(key, {
            symbol: subject.symbol,
            price: prior.price,
            currency: prior.currency,
            fetchedAt: prior.fetchedAt,
          })
        }
      } else if (prior !== undefined) {
        next.set(key, {
          symbol: subject.symbol,
          price: prior.price,
          currency: prior.currency,
          fetchedAt: prior.fetchedAt,
        })
      }
    }
  }

  if (preserveLegacy) {
    preserveLegacyCursors(next, priorCursors)
  }

  return next
}

const symbolsNeedingCloses = (
  alerts: readonly AlertDoc[],
  source: SubjectSource,
): readonly string[] =>
  alerts.flatMap((alert) => {
    const subject = alert.rule === 'day-move-exceeds-pct' ? subjectOf(alert, source) : null

    return subject === null ? [] : [subject.symbol]
  })

type Outcome = 'recorded' | 'failed' | 'dropped'

const pendingOf = (input: AlertStageInput, alert: AlertDoc, firing: Firing): PendingFiring => ({
  owner: input.owner,
  alert: alert.id,
  firedAt: input.now.toISOString(),
  message: firing.message,
  price: firing.price,
  currency: firing.currency,
  link: alertSubjectPath(alert) ?? '/',
})

const refused = (error: unknown): boolean =>
  error instanceof CmsError && (error.status === BAD_REQUEST || error.status === NOT_FOUND)

const failure = (firing: PendingFiring, step: string, error: unknown): string =>
  `alert ${firing.alert} ${step}${refused(error) ? ' refused, crossing dropped' : ''}: ${describeError(error)}`

const record = async (
  cms: CmsClient,
  firing: PendingFiring,
  retry: boolean,
  errors: string[],
): Promise<Outcome> => {
  const { link: _link, ...event } = firing

  try {
    if (!(retry && (await cms.alertEventExists(firing.alert, firing.firedAt)))) {
      await cms.createAlertEvent(event)
    }
  } catch (error) {
    errors.push(failure(firing, 'event write', error))

    return refused(error) ? 'dropped' : 'failed'
  }

  try {
    await cms.markAlertFired(firing.alert, firing.firedAt)
  } catch (error) {
    errors.push(failure(firing, 'cooldown stamp', error))

    return refused(error) ? 'dropped' : 'failed'
  }

  return 'recorded'
}

interface MailWords {
  readonly subject: (count: number) => string
  readonly lede: string
  readonly at: (instant: string) => string
  readonly inbox: string
  readonly closing: readonly string[]
}

const MAIL_WORDS: Record<LabelLocale, MailWords> = {
  en: {
    subject: (count) => `${count} price alert${count === 1 ? '' : 's'}`,
    lede: 'These price alerts fired on your account:',
    at: (instant) => `at ${instant}`,
    inbox: 'They also wait in the inbox on your dashboard:',
    closing: [
      'Each alert then stays quiet for its cooldown. Pause or delete an alert on the page linked',
      'under it.',
    ],
  },
  ro: {
    subject: (count) =>
      count === 1
        ? 'o alertă de preț'
        : `${count} ${count % 100 === 0 || count % 100 > 19 ? 'de ' : ''}alerte de preț`,
    lede: 'Aceste alerte de preț s-au declanșat în contul tău:',
    at: (instant) => `la ${instant}`,
    inbox: 'Le găsești și pe prima pagină din Portofoliu:',
    closing: [
      'După aceea, fiecare alertă tace cât timp ai ales în regula ei. O poți opri sau',
      'șterge pe pagina din linkul de sub ea.',
    ],
  },
}

const mailLine = (firing: PendingFiring, now: Date, locale: LabelLocale): readonly string[] => {
  const { message, firedAt, link } = firing
  // The stored sentence is the English one.
  const said = locale === 'en' ? message : firedText(message, locale)
  const when = firedAt === now.toISOString() ? '' : ` (${MAIL_WORDS[locale].at(firedAt)})`

  return [`  - ${said}${when}`, `    ${WEB_ORIGIN}${link}`]
}

const mailOf = (firings: readonly PendingFiring[], now: Date, locale: LabelLocale): AlertMail => {
  const words = MAIL_WORDS[locale]

  return {
    subject: `Portofoliu: ${words.subject(firings.length)}`,
    lines: [
      words.lede,
      '',
      ...firings.flatMap((firing) => mailLine(firing, now, locale)),
      '',
      `${words.inbox} ${WEB_ORIGIN}/`,
      '',
      ...words.closing,
    ],
  }
}

const deliver = async (
  env: Env,
  input: AlertStageInput,
  firings: readonly PendingFiring[],
  errors: string[],
): Promise<boolean> => {
  if (firings.length === 0 || input.ownerEmail === null) {
    if (firings.length > 0) {
      errors.push('alert mail skipped: the account has no address on its owner record')
    }

    return false
  }

  try {
    await sendMemberMail(
      env,
      input.ownerEmail,
      mailOf(firings, input.now, input.emailLanguage ?? 'en'),
    )

    return true
  } catch (error) {
    errors.push(`alert mail: ${describeError(error)}`)

    return false
  }
}

// Beside the mail and never instead of it: a phone can be off, and a failed push is not retried.
const push = async (
  env: Env,
  { cms, owner, now }: AlertStageInput,
  firings: readonly PendingFiring[],
  errors: string[],
): Promise<number> => {
  if (firings.length === 0 || !pushConfigured(env)) {
    return 0
  }

  try {
    const outcome = await pushFirings(env, await cms.listPushDevices(owner), firings, now)

    errors.push(...outcome.errors)

    const removals = await Promise.allSettled(outcome.gone.map((id) => cms.deletePushDevice(id)))

    for (const removal of removals) {
      // The member may have removed the phone in the meantime.
      if (removal.status === 'rejected' && !refused(removal.reason)) {
        errors.push(`removing a phone: ${describeError(removal.reason)}`)
      }
    }

    return outcome.pushed
  } catch (error) {
    errors.push(`alert push: ${describeError(error)}`)

    return 0
  }
}

const freshFirings = (
  input: AlertStageInput,
  cursors: TenantCursors,
  splits: ReadonlyMap<string, string>,
): { evaluated: number; firings: PendingFiring[] } => {
  const retried = new Set(input.retries.map((firing) => firing.alert))
  const firings: PendingFiring[] = []
  let evaluated = 0

  for (const alert of input.alerts) {
    const reading = retried.has(alert.id) ? null : readingFor(alert, input, cursors, splits)
    const firing = reading === null ? null : evaluateAlert(alert, reading, input.now)

    evaluated += reading === null ? 0 : 1

    if (firing !== null) {
      firings.push(pendingOf(input, alert, firing))
    }
  }

  return { evaluated, firings }
}

const evaluateAlerts = async (env: Env, input: AlertStageInput): Promise<AlertStageResult> => {
  if (input.alerts.length === 0 && input.retries.length === 0) {
    return NOTHING
  }

  const priorCursors = input.cursors ?? EMPTY_CURSORS
  const splits = input.splits ?? EMPTY_SPLITS
  const researchReadable = input.researchReadable ?? true
  const baselineCursors = baselineCursorsFor(
    input.alerts,
    input,
    input.previous,
    priorCursors,
    researchReadable,
  )
  const nextCursors = advanceCursors(
    input.alerts,
    input,
    input.prices,
    input.previous,
    priorCursors,
    {
      researchReadable,
      closesReadable: input.closesReadable ?? true,
    },
  )
  const errors: string[] = []
  const recorded: PendingFiring[] = []
  const pending: PendingFiring[] = []
  const { evaluated, firings } = freshFirings(input, priorCursors, splits)
  const attempts = [
    ...input.retries.map((firing) => ({ firing, retry: true })),
    ...firings.map((firing) => ({ firing, retry: false })),
  ]

  for (const { firing, retry } of attempts) {
    const outcome = await record(input.cms, firing, retry, errors)

    if (outcome === 'recorded') {
      recorded.push(firing)
    } else if (outcome === 'failed') {
      pending.push(firing)
    }
  }

  const [mailed, pushed] = await Promise.all([
    deliver(env, input, recorded, errors),
    push(env, input, recorded, errors),
  ])

  return {
    evaluated,
    fired: recorded.length,
    mailed,
    pushed,
    errors,
    pending,
    cursors: nextCursors,
    baselineCursors,
  }
}

const pruneAcknowledgedEvents = async (
  cms: CmsClient,
  owner: number,
  now: Date,
): Promise<PruneOutcome> => {
  const firedBefore = new Date(
    now.getTime() - ACKNOWLEDGED_EVENT_RETENTION_DAYS * DAY_MS,
  ).toISOString()

  try {
    return { deleted: await cms.deleteAcknowledgedEvents(owner, firedBefore), errors: [] }
  } catch (error) {
    return { deleted: 0, errors: [`alert event prune: ${describeError(error)}`] }
  }
}

export type { AlertStageInput, AlertStageResult, PruneOutcome, SubjectSource }
export {
  ACKNOWLEDGED_EVENT_RETENTION_DAYS,
  evaluateAlerts,
  pruneAcknowledgedEvents,
  symbolsNeedingCloses,
}
