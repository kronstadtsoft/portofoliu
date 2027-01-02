import {
  addDays,
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  describeError,
  FIRST_INSTANT,
  LAST_INSTANT,
  type LabelLocale,
  type Mover,
  type NetWorthBreakdown,
  type NetWorthPrice,
  type PeriodChange,
  parseJson,
  periodDays,
  readPeriodChange,
  type StockSplit,
  SUMMARY_EMAIL_PERIODS,
  type SummaryEmail,
  summaryEmailDay,
  WEB_ORIGIN,
} from '@portfolio/shared'
import type { CmsClient } from './cms'
import {
  allDocs,
  type HoldingDoc,
  type PriceDoc,
  toHolding,
  type UserSettingsDoc,
} from './cmsTypes'
import { type AlertMail, sendMemberMail } from './mail'
import { listPrefixKeys, ownerStateKey, R2_DELETE_BATCH_SIZE } from './r2OwnerState'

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
  readonly unvalued: string
  readonly ahead: string
  readonly more: (count: number) => string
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
    unvalued: 'Not counted, because they have no value now',
    ahead: 'In your calendar for the next 7 days',
    more: (count) => `and ${count} more`,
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
    unvalued: 'Nu sunt socotite, pentru că acum nu au o valoare',
    ahead: 'În calendarul tău, în următoarele 7 zile',
    more: (count) => `și încă ${count}`,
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

interface Coming {
  readonly events: readonly ComingEvent[]
  /** How many more there are than the email names. */
  readonly more: number
}

const NOTHING_AHEAD: Coming = { events: [], more: 0 }

interface Summary {
  readonly change: PeriodChange & { readonly since: string; readonly until: string }
  /** What is owned without a value, and is in neither total. */
  readonly unvalued: readonly string[]
  readonly coming: Coming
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
  { change, unvalued, coming }: Summary,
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
      ...(unvalued.length === 0
        ? []
        : ['', `${words.unvalued}: ${unvalued.map(onOneLine).join(', ')}.`]),
      ...(coming.events.length === 0
        ? []
        : [
            '',
            `${words.ahead}:`,
            ...coming.events.map((event) => `  - ${day(event.day)}: ${onOneLine(event.title)}`),
            ...(coming.more === 0 ? [] : [`  ${words.more(coming.more)}`]),
          ]),
      '',
      `${words.page} ${WEB_ORIGIN}/summary${every === 'weekly' ? '' : `?period=${SUMMARY_EMAIL_PERIODS[every]}`}`,
      '',
      `${words.closing} ${WEB_ORIGIN}/settings`,
    ],
  }
}

const comingEvents = async (cms: CmsClient, owner: number, today: string): Promise<Coming> => {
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

  const events = allDocs(body).flatMap((doc) => {
    const record = asRecord(doc)
    const day = asNonEmptyString(record?.['date'])?.slice(0, today.length)
    const title = asNonEmptyString(record?.['title'])

    return day === undefined || title === undefined ? [] : [{ day, title }]
  })
  const total = asFiniteNumber(asRecord(body)?.['totalDocs']) ?? 0

  return { events, more: Math.max(0, total - events.length) }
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

const sentFor = async (bucket: R2Bucket, owner: number): Promise<string | undefined> => {
  const object = await bucket.get(ownerStateKey(SENT_PREFIX, owner))

  return object === null
    ? undefined
    : asNonEmptyString(asRecord(parseJson(await object.text()))?.['day'])
}

/** Drops the day of each member who left or no longer wants a summary. */
const forgetSummaries = async (
  bucket: R2Bucket,
  works: readonly { readonly settings: UserSettingsDoc }[],
  errors: string[],
): Promise<void> => {
  const wanted = new Set(
    works.flatMap(({ settings }) =>
      settings.summaryEmail === null ? [] : [ownerStateKey(SENT_PREFIX, settings.owner)],
    ),
  )

  try {
    const keys = (await listPrefixKeys(bucket, SENT_PREFIX)).filter((key) => !wanted.has(key))

    if (keys.length > 0) {
      await bucket.delete(keys.slice(0, R2_DELETE_BATCH_SIZE))
    }
  } catch (error) {
    errors.push(`sent summaries: ${describeError(error)}`)
  }
}

interface SummaryLedgerNow {
  readonly holdings: readonly HoldingDoc[]
  readonly breakdown: NetWorthBreakdown
  /** As they were stored before this run. */
  readonly prices: ReadonlyMap<string, PriceDoc>
  /** The prices that this run took or confirmed. */
  readonly fresh: ReadonlyMap<string, NetWorthPrice>
  /** When the stock of each symbol was last split, this run included. */
  readonly splits: ReadonlyMap<string, string>
}

/**
 * Whether this run took the first price after a split. The ratio is stored with that price, and known
 * to the next run. Until a price comes, the holding keeps its value from before the split.
 */
const meetsSplit = ({ holdings, prices, fresh, splits }: SummaryLedgerNow): boolean =>
  holdings.some(({ symbol }) => {
    const split = symbol === null ? undefined : splits.get(symbol)

    if (symbol === null || split === undefined) {
      return false
    }

    const stored = prices.get(symbol)
    const taken = fresh.get(symbol)

    return (
      taken !== undefined &&
      taken.fetchedAt !== stored?.fetchedAt &&
      Date.parse(split) !== Date.parse(stored?.splitAt ?? '')
    )
  })

/** The holdings a month can have ended with and that were closed before its email goes. */
const closedHoldings = async (cms: CmsClient, owner: number): Promise<readonly HoldingDoc[]> =>
  allDocs(
    await cms.readOwned(
      owner,
      '/api/holdings?depth=0&pagination=false&where[closedAt][exists]=true',
    ),
  ).flatMap((doc) => toHolding(doc) ?? [])

/**
 * Sends the summary a member asked for, once for its day. The day is stored before the email goes
 * and stays when sending fails: the email service can fail after it took the message, and a retry
 * every quarter of an hour could fill a mailbox.
 */
const sendSummary = async (
  env: Env,
  cms: CmsClient,
  settings: UserSettingsDoc,
  ledger: SummaryLedgerNow,
  now: Date,
  errors: string[],
): Promise<void> => {
  const { owner, ownerEmail, summaryEmail: every, timeZone } = settings
  const day = every === null ? null : summaryEmailDay(every, now, timeZone)

  if (every === null || day === null || ownerEmail === null || meetsSplit(ledger)) {
    return
  }

  try {
    if ((await sentFor(env.OPS, owner)) === day) {
      return
    }

    const { breakdown, holdings, prices } = ledger
    const days = periodDays(SUMMARY_EMAIL_PERIODS[every], day)
    const [closed, coming] = await Promise.all([
      days.current ? [] : closedHoldings(cms, owner),
      days.current ? comingEvents(cms, owner, day) : NOTHING_AHEAD,
    ])
    const change = await readPeriodChange(
      (path) => cms.readOwned(owner, path),
      { breakdown, holdings: [...holdings, ...closed], splits: splitsIn(prices) },
      days,
    )

    await env.OPS.put(ownerStateKey(SENT_PREFIX, owner), JSON.stringify({ day }), {
      httpMetadata: { contentType: 'application/json' },
    })

    // Nothing to sum up yet: no stored day to compare with, or nothing owned at either end.
    if (change === null || (breakdown.holdings.length === 0 && change.from === 0)) {
      return
    }

    const unvalued = days.current
      ? breakdown.holdings
          .filter(({ name, value }) => value === null && !change.leftOut.includes(name))
          .map(({ name }) => name)
      : []

    await sendMemberMail(
      env,
      ownerEmail,
      summaryMail(
        every,
        { change, unvalued, coming },
        breakdown.baseCurrency,
        settings.emailLanguage,
      ),
    )
  } catch (error) {
    errors.push(`summary mail: ${describeError(error)}`)
  }
}

export { forgetSummaries, sendSummary }
