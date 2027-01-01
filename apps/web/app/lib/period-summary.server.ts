import {
  addDays,
  factorsTo,
  isIncome,
  isTrade,
  type Mover,
  OLDEST_START_DAYS,
  type PeriodDays,
  periodChange,
  periodDays,
  type SummaryPeriod,
  wallClockToUtc,
} from '@portfolio/shared'
import { readInboxLines, totalOf } from './alerts'
import { readEvents } from './calendar-data'
import { asNumber, asText, docsOf, query } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { todayIso } from './ledger-fields'
import { log } from './log.server'
import { computePortfolio, type Portfolio } from './portfolio.server'
import { listTransactions } from './transactions.server'

/** How many alerts, notes and events the page names before it only counts them. */
const LISTED = 5

// Never a bare day as a bound: the CMS reads one as a whole day, and then skips the other bound.
const FIRST_INSTANT = 'T00:00:00.000Z'

const LAST_INSTANT = 'T23:59:59.999Z'

interface StoredDay {
  readonly date: string
  readonly breakdown: unknown
}

const storedDay = async (
  cms: CmsReader,
  currency: string,
  sort: 'date' | '-date',
  between: readonly [string, string],
): Promise<StoredDay | null> => {
  const body = await cms.read(
    `/api/snapshots?${query({
      depth: '0',
      limit: '1',
      sort,
      'where[baseCurrency][equals]': currency,
      'where[date][greater_than_equal]': `${between[0]}${FIRST_INSTANT}`,
      'where[date][less_than_equal]': `${between[1]}${LAST_INSTANT}`,
    })}`,
  )
  const [row] = docsOf(body)
  const date = asText(row?.['date'])?.slice(0, 10)
  return date === undefined ? null : { date, breakdown: row?.['breakdown'] }
}

/** The change between the stored day the period starts from and its end, or null without both. */
const readChange = async (cms: CmsReader, portfolio: Portfolio, days: PeriodDays) => {
  const { breakdown } = portfolio
  const near = (day: string) =>
    storedDay(cms, breakdown.baseCurrency, '-date', [addDays(day, -OLDEST_START_DAYS), day])
  const [before, end] = await Promise.all([
    near(days.after),
    days.current ? { date: days.until, breakdown } : near(days.until),
  ])
  // A ledger that is younger than the period is compared with its first day.
  const start =
    before ??
    (await storedDay(cms, breakdown.baseCurrency, 'date', [
      addDays(days.after, 1),
      addDays(days.until, -1),
    ]))
  if (start === null || end === null || start.date >= end.date) {
    return null
  }
  const change = periodChange(
    start.breakdown,
    end.breakdown,
    { after: start.date, until: end.date },
    portfolio,
  )
  if (change === null) {
    return null
  }
  // A holding in a stored day can have been deleted since.
  const ids = new Set(portfolio.holdings.map(({ id }) => id))
  const linked = (movers: readonly Mover[]) =>
    movers.map((mover) => ({ ...mover, exists: ids.has(mover.holdingId) }))
  return {
    ...change,
    up: linked(change.up),
    down: linked(change.down),
    since: start.date,
    until: end.date,
  }
}

/** Said apart from a failed read: no stored day is there to compare with. */
const NO_START = 'no-start'

/** What the member recorded in the period, in the base currency at the rates of today. */
const readRecorded = async (cms: CmsReader, portfolio: Portfolio, days: PeriodDays) => {
  const entries = await listTransactions(cms, {
    'where[date][greater_than_equal]': `${addDays(days.after, 1)}${FIRST_INSTANT}`,
    'where[date][less_than_equal]': `${days.until}${LAST_INSTANT}`,
  })
  const factorOf = factorsTo(portfolio.fxRates, portfolio.breakdown.baseCurrency)
  const sum = (counts: (entry: (typeof entries)[number]) => boolean) =>
    entries
      .filter(counts)
      .reduce((total, { amount, currency }) => total + amount * (factorOf(currency) ?? 0), 0)
  return {
    bought: entries.filter(({ type }) => type === 'buy').length,
    sold: entries.filter(({ type }) => type === 'sell').length,
    income: sum(({ type }) => isIncome(type)),
    fees: sum(({ type }) => type === 'fee'),
    unconverted: entries.filter(
      ({ type, currency }) => !isTrade(type) && factorOf(currency) === null,
    ).length,
  }
}

const listed = async <Row>(
  cms: CmsReader,
  path: string,
  filter: Readonly<Record<string, string>>,
  rowsIn: (body: unknown) => readonly Row[],
) => {
  const body = await cms.read(`${path}?${query({ limit: String(LISTED), ...filter })}`)
  const rows = rowsIn(body)
  return { rows, more: Math.max(0, totalOf(body, rows.length) - rows.length) }
}

const notesIn = (body: unknown) =>
  docsOf(body).flatMap((doc) => {
    const id = asNumber(doc['id'])
    const company = asText(doc['company'])
    return id === null || company === null ? [] : [{ id, company }]
  })

/** From the first instant of the period in the member's own zone to its last. */
const within = (field: string, days: PeriodDays, timeZone: string) => {
  const startOf = (day: string) => wallClockToUtc(Date.parse(day), timeZone).toISOString()
  return {
    [`where[${field}][greater_than_equal]`]: startOf(addDays(days.after, 1)),
    [`where[${field}][less_than]`]: startOf(addDays(days.until, 1)),
  }
}

/** One part of the page, or null when it could not be read: the others are worth showing alone. */
const ifRead = async <Part>(name: string, part: Promise<Part>): Promise<Part | null> => {
  try {
    return await part
  } catch (error) {
    // The way to the sign-in page is thrown too.
    if (error instanceof Response) {
      throw error
    }
    log('warn', 'a part of the summary could not be read', { part: name, error: String(error) })
    return null
  }
}

/** What happened in a ledger over a period, and for one that ends today, what comes next. */
export async function readPeriodSummary(cms: CmsReader, period: SummaryPeriod, now: Date) {
  const portfolio = await computePortfolio(cms)
  const { timeZone } = portfolio
  const today = todayIso(timeZone)
  const days = periodDays(period, today)
  const ahead = addDays(today, period === '30d' ? 30 : 7)
  const [change, recorded, alerts, notes, events] = await Promise.all([
    ifRead(
      'snapshots',
      readChange(cms, portfolio, days).then((found) => found ?? NO_START),
    ),
    ifRead('transactions', readRecorded(cms, portfolio, days)),
    ifRead(
      'alerts',
      listed(
        cms,
        '/api/alert-events',
        { depth: '1', sort: '-firedAt', ...within('firedAt', days, timeZone) },
        (body) => readInboxLines(body, now),
      ),
    ),
    ifRead(
      'research',
      listed(
        cms,
        '/api/research',
        { depth: '0', sort: '-updatedAt', ...within('updatedAt', days, timeZone) },
        notesIn,
      ),
    ),
    days.current
      ? ifRead(
          'calendar',
          listed(
            cms,
            '/api/events',
            {
              depth: '1',
              sort: 'date,id',
              'where[done][not_equals]': 'true',
              'where[date][greater_than_equal]': `${today}${FIRST_INSTANT}`,
              'where[date][less_than_equal]': `${ahead}${LAST_INSTANT}`,
            },
            readEvents,
          ),
        )
      : null,
  ])
  return {
    period,
    empty: portfolio.holdings.length === 0,
    currency: portfolio.breakdown.baseCurrency,
    timeZone,
    /** The first day of the period and its last, both counted in it. */
    first: addDays(days.after, 1),
    last: days.until,
    change,
    recorded,
    alerts,
    notes,
    events,
    /** Null for a period that is over, which has nothing ahead of it. */
    eventsUntil: days.current ? ahead : null,
  }
}

export type PeriodSummary = Awaited<ReturnType<typeof readPeriodSummary>>
