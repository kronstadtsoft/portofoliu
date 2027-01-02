import {
  addDays,
  asNonEmptyString,
  asRecord,
  describeError,
  FIRST_INSTANT,
  LAST_INSTANT,
  type LabelLocale,
  type Mover,
  type NetWorthBreakdown,
  type PeriodChange,
  periodDays,
  readPeriodChange,
  type StockSplit,
  SUMMARY_EMAIL_PERIODS,
  type SummaryEmail,
  summaryEmailDay,
  WEB_ORIGIN,
} from '@portfolio/shared'
import type { CmsClient } from './cms'
import { allDocs, type HoldingDoc, type PriceDoc, type UserSettingsDoc } from './cmsTypes'
import { type AlertMail, sendMemberMail } from './mail'
import {
  type OwnerStateRead,
  ownerStateKey,
  readOwnerStates,
  writeOwnerStates,
} from './r2OwnerState'

const DAYS_AHEAD = 7

const EVENTS_LISTED = 5

interface SummaryWords {
  readonly subject: Record<SummaryEmail, string>
  readonly range: (since: string, until: string) => string
  readonly total: string
  readonly change: string
  readonly market: string
  readonly traded: string
  readonly revalued: string
  readonly up: string
  readonly down: string
  readonly leftOut: string
  readonly ahead: string
  readonly page: string
  readonly closing: string
}

const WORDS: Record<LabelLocale, SummaryWords> = {
  en: {
    subject: { weekly: 'Portofoliu: your week', monthly: 'Portofoliu: your month' },
    range: (since, until) => `From ${since} to ${until}.`,
    total: 'Net worth',
    change: 'Change',
    market: 'Prices and exchange rates',
    traded: 'Bought, sold, added, removed',
    revalued: 'Values you entered',
    up: 'Rose the most',
    down: 'Fell the most',
    leftOut:
      'Left out of both totals, because a price or an exchange rate was missing at one end, or after a stock split',
    ahead: 'In your calendar for the next 7 days',
    page: 'The whole summary:',
    closing: 'You asked for this email in Settings, and can turn it off there:',
  },
  ro: {
    subject: { weekly: 'Portofoliu: săptămâna ta', monthly: 'Portofoliu: luna ta' },
    range: (since, until) => `De la ${since} la ${until}.`,
    total: 'Avere netă',
    change: 'Schimbare',
    market: 'Prețuri și cursuri valutare',
    traded: 'Cumpărat, vândut, adăugat, scos',
    revalued: 'Valori introduse de tine',
    up: 'Au crescut cel mai mult',
    down: 'Au scăzut cel mai mult',
    leftOut:
      'Lăsate în afara ambelor totaluri, pentru că lipsea un preț sau un curs la unul dintre capete, sau după o divizare de acțiuni',
    ahead: 'În calendarul tău, în următoarele 7 zile',
    page: 'Rezumatul complet:',
    closing: 'Ai cerut acest email în Setări și îl poți opri de acolo:',
  },
}

const TAGS: Record<LabelLocale, string> = { en: 'en-IE', ro: 'ro-RO' }

interface Formats {
  readonly money: (amount: number) => string
  readonly moved: (amount: number) => string
  readonly percent: (value: number) => string
  readonly day: (day: string) => string
}

const formatsFor = (locale: LabelLocale, currency: string): Formats => {
  const tag = TAGS[locale]
  // The code and not the symbol: a plain email must not leave open which dollar is meant.
  const money = { style: 'currency', currency, currencyDisplay: 'code' } as const
  const signed = { signDisplay: 'exceptZero' } as const
  const [plain, moved, percent, day] = [
    new Intl.NumberFormat(tag, money),
    new Intl.NumberFormat(tag, { ...money, ...signed }),
    new Intl.NumberFormat(tag, {
      ...signed,
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }),
    new Intl.DateTimeFormat(tag, {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
  ]

  return {
    money: (amount) => plain.format(amount),
    moved: (amount) => moved.format(amount),
    percent: (value) => `${percent.format(value)}%`,
    day: (date) => day.format(new Date(date)),
  }
}

interface ComingEvent {
  readonly day: string
  readonly title: string
}

interface Summary {
  readonly change: PeriodChange & { readonly since: string; readonly until: string }
  readonly events: readonly ComingEvent[]
}

/** A name or a title is the member's own text, and has to stay on its line. */
const onOneLine = (text: string): string => text.replace(/\s+/gu, ' ').trim()

const moverLines = (
  title: string,
  movers: readonly Mover[],
  { moved, percent }: Formats,
): readonly string[] =>
  movers.length === 0
    ? []
    : [
        '',
        `${title}:`,
        ...movers.map(
          ({ name, amount, changePct }) =>
            `  - ${onOneLine(name)}: ${moved(amount)} (${percent(changePct)})`,
        ),
      ]

const summaryMail = (
  every: SummaryEmail,
  { change, events }: Summary,
  currency: string,
  locale: LabelLocale,
): AlertMail => {
  const words = WORDS[locale]
  const formats = formatsFor(locale, currency)
  const { money, moved, percent, day } = formats
  const pct = change.changePct === null ? '' : ` (${percent(change.changePct)})`
  const parts = [
    [words.market, change.market],
    [words.traded, change.traded],
    [words.revalued, change.revalued],
  ] as const

  return {
    subject: words.subject[every],
    lines: [
      words.range(day(change.since), day(change.until)),
      '',
      `${words.total}: ${money(change.to)}`,
      `${words.change}: ${moved(change.to - change.from)}${pct}`,
      ...parts
        .filter(([, amount]) => amount !== 0)
        .map(([label, amount]) => `  - ${label}: ${moved(amount)}`),
      ...moverLines(words.up, change.up, formats),
      ...moverLines(words.down, change.down, formats),
      ...(change.leftOut.length === 0
        ? []
        : ['', `${words.leftOut}: ${change.leftOut.map(onOneLine).join(', ')}.`]),
      ...(events.length === 0
        ? []
        : [
            '',
            `${words.ahead}:`,
            ...events.map((event) => `  - ${day(event.day)}: ${onOneLine(event.title)}`),
          ]),
      '',
      `${words.page} ${WEB_ORIGIN}/summary${every === 'weekly' ? '' : `?period=${SUMMARY_EMAIL_PERIODS[every]}`}`,
      '',
      `${words.closing} ${WEB_ORIGIN}/settings`,
    ],
  }
}

const comingEvents = async (
  cms: CmsClient,
  owner: number,
  today: string,
): Promise<readonly ComingEvent[]> => {
  const body = await cms.readOwned(
    owner,
    `/api/events?${new URLSearchParams({
      depth: '0',
      limit: String(EVENTS_LISTED),
      sort: 'date,id',
      'where[done][not_equals]': 'true',
      'where[date][greater_than_equal]': `${today}${FIRST_INSTANT}`,
      'where[date][less_than_equal]': `${addDays(today, DAYS_AHEAD)}${LAST_INSTANT}`,
    })}`,
  )

  return allDocs(body).flatMap((doc) => {
    const record = asRecord(doc)
    const day = asNonEmptyString(record?.['date'])?.slice(0, today.length)
    const title = asNonEmptyString(record?.['title'])

    return day === undefined || title === undefined ? [] : [{ day, title }]
  })
}

const splitsIn = (prices: ReadonlyMap<string, PriceDoc>): ReadonlyMap<string, StockSplit> =>
  new Map(
    [...prices].flatMap(([symbol, { splitAt, splitRatio }]) =>
      typeof splitAt === 'string' && typeof splitRatio === 'number'
        ? [[symbol, { at: splitAt, ratio: splitRatio }] as const]
        : [],
    ),
  )

// One object per member, with the day of their last summary. The settings row cannot hold it: the
// key of this worker reads the settings of members and may not write them.
const SENT_PREFIX = 'state/summaries/'

type SentSummaries = OwnerStateRead<string>

const readSentSummaries = (bucket: R2Bucket, errors: string[]): Promise<SentSummaries> =>
  readOwnerStates(bucket, {
    prefix: SENT_PREFIX,
    owner: null,
    label: 'sent summary',
    parse: (raw) => asNonEmptyString(asRecord(raw)?.['day']) ?? null,
    errors,
  })

const keepSent = async (
  bucket: R2Bucket,
  owner: number,
  day: string | undefined,
): Promise<void> => {
  const key = ownerStateKey(SENT_PREFIX, owner)

  await (day === undefined
    ? bucket.delete(key)
    : bucket.put(key, JSON.stringify({ day }), {
        httpMetadata: { contentType: 'application/json' },
      }))
}

/** Drops the day of each member who left or no longer wants a summary. */
const forgetSummaries = async (
  bucket: R2Bucket,
  sent: SentSummaries,
  works: readonly { readonly settings: UserSettingsDoc }[],
  errors: string[],
): Promise<void> => {
  const wanted = new Set(
    works.flatMap(({ settings }) => (settings.summaryEmail === null ? [] : [settings.owner])),
  )

  await writeOwnerStates(bucket, {
    prefix: SENT_PREFIX,
    updates: [],
    removed: [...sent.entries.keys()].filter((owner) => !wanted.has(owner)),
    formatWriteError: (_owner, error) => `sent summary write: ${describeError(error)}`,
    formatDeleteError: (error) => `sent summary delete: ${describeError(error)}`,
    errors,
  })
}

interface SummaryLedgerNow {
  readonly holdings: readonly HoldingDoc[]
  readonly breakdown: NetWorthBreakdown
  readonly prices: ReadonlyMap<string, PriceDoc>
}

/**
 * Sends the summary a member asked for, once for its day. The day is stored before the email goes,
 * so a run that stops half way loses one email rather than sending it every quarter of an hour. An
 * email that is refused gives the day back, and the next run tries again.
 */
const sendSummary = async (
  env: Env,
  cms: CmsClient,
  settings: UserSettingsDoc,
  { holdings, breakdown, prices }: SummaryLedgerNow,
  sent: SentSummaries,
  now: Date,
  errors: string[],
): Promise<boolean> => {
  const { owner, ownerEmail, summaryEmail: every, timeZone } = settings
  const last = sent.entries.get(owner)
  // Without the days that were sent, another email could be a second one.
  const isUnknown = sent.listFailed || sent.unreadableOwners.has(owner)
  const day = every === null ? null : summaryEmailDay(every, now, timeZone)

  if (every === null || day === null || day === last || ownerEmail === null || isUnknown) {
    return false
  }

  try {
    const days = periodDays(SUMMARY_EMAIL_PERIODS[every], day)
    const [change, events] = await Promise.all([
      readPeriodChange(
        (path) => cms.readOwned(owner, path),
        { breakdown, holdings, splits: splitsIn(prices) },
        days,
      ),
      days.current ? comingEvents(cms, owner, day) : [],
    ])

    await keepSent(env.OPS, owner, day)

    // A ledger without a stored day to compare with has nothing to sum up yet.
    if (change === null) {
      return false
    }

    try {
      await sendMemberMail(
        env,
        ownerEmail,
        summaryMail(every, { change, events }, breakdown.baseCurrency, settings.emailLanguage),
      )
    } catch (error) {
      await keepSent(env.OPS, owner, last)

      throw error
    }

    return true
  } catch (error) {
    errors.push(`summary mail: ${describeError(error)}`)

    return false
  }
}

export type { SentSummaries }
export { forgetSummaries, readSentSummaries, sendSummary }
