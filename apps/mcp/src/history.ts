import {
  addDays,
  type CurrencyCode,
  dayIn,
  type Mover,
  periodDays,
  readPeriodChange,
  type SummaryPeriod,
} from '@portfolio/shared'
import { z } from 'zod'
import type { KeyedCms } from './cms'
import { listAllHoldings, readSettings } from './docs'
import { countSnapshots, inBaseCurrency, listSnapshots, type SnapshotPoint } from './market'
import { readPortfolio } from './portfolio'
import { BadInput, type Cap, MAX_LIMIT, paged } from './shape'

const DAY_MS = 86_400_000

const HISTORY_DAYS = 365

const DAY_KEY_LENGTH = 10

const ISO_DAY = /^\d{4}-\d{2}-\d{2}(?:$|T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$)/

const BY_WINDOW: Cap = {
  max: MAX_LIMIT,
  narrow: 'Ask for a shorter window instead, with `from` and `to`.',
}

interface DayWindow {
  readonly from: string
  readonly to: string
}

interface HistoryPoint {
  readonly date: string
  readonly value: number
  readonly currency: CurrencyCode
  readonly unvaluedCount: number | null
  readonly observedAt: string | null
}

interface HistoryRequest {
  readonly from?: string | undefined
  readonly to?: string | undefined
  readonly limit: number
}

const startOfUtcDay = (at: Date): string =>
  new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate())).toISOString()

const dayKey = (iso: string): string => iso.slice(0, DAY_KEY_LENGTH)

const dayGiven = (name: string, value: string): string => {
  const parsed = new Date(value)

  if (
    !ISO_DAY.test(value) ||
    !z.iso.date().safeParse(dayKey(value)).success ||
    Number.isNaN(parsed.getTime())
  ) {
    throw new BadInput(
      `\`${name}\` is not a date Portofoliu can read: ${JSON.stringify(value)}. Pass an ` +
        'ISO-8601 date, either 2026-08-10 or 2026-08-10T00:00:00.000Z, or leave it out for ' +
        'the default window. A day written any other way is refused rather than guessed at, ' +
        'because 01/08/2026 means two different days on two continents.',
    )
  }

  return startOfUtcDay(parsed)
}

const windowOf = (request: HistoryRequest, now: Date): DayWindow => {
  const to = request.to === undefined ? startOfUtcDay(now) : dayGiven('to', request.to)
  const from =
    request.from === undefined
      ? startOfUtcDay(new Date(Date.parse(to) - (HISTORY_DAYS - 1) * DAY_MS))
      : dayGiven('from', request.from)

  if (Date.parse(from) > Date.parse(to)) {
    throw new BadInput(
      `\`from\` is ${dayKey(from)} and \`to\` is ${dayKey(to)}, so the window ends before it ` +
        'begins and no day can fall inside it. An empty series would look like an account ' +
        'with no history, so this is refused instead. Pass a `from` on or before `to`.',
    )
  }

  return { from, to }
}

const excludedNote = (excluded: number, currency: CurrencyCode): string =>
  `${excluded} stored ${excluded === 1 ? 'day was' : 'days were'} left out of this series ` +
  `because ${excluded === 1 ? 'it was' : 'they were'} recorded in a different base currency ` +
  `than the account's current ${currency}. Comparing across a base-currency change would ` +
  'report the change itself as a gain, so those days are dropped rather than converted. They ' +
  'are counted across the whole window, not only the part returned here.'

const asPoint =
  (currency: CurrencyCode) =>
  (point: SnapshotPoint): HistoryPoint => ({
    date: point.date,
    value: point.totalValue,
    currency,
    unvaluedCount: point.unvaluedCount,
    observedAt: point.observedAt,
  })

const netWorthHistory = async (cms: KeyedCms, request: HistoryRequest): Promise<unknown> => {
  const { from, to } = windowOf(request, new Date())
  const window = {
    'where[date][greater_than_equal]': from,
    'where[date][less_than_equal]': to,
  }
  const [{ baseCurrency }, stored] = await Promise.all([
    readSettings(cms),
    countSnapshots(cms, window),
  ])
  const series = await listSnapshots(cms, request.limit, {
    ...window,
    ...inBaseCurrency(baseCurrency),
  })
  const points = series.rows.map(asPoint(baseCurrency))
  const excluded = Math.max(stored - series.total, 0)

  return {
    baseCurrency,
    requestedFrom: from,
    requestedTo: to,
    coveredFrom: points.at(-1)?.date ?? null,
    coveredTo: points[0]?.date ?? null,
    ...paged(points, series.total, request.limit, BY_WINDOW),
    excludedForCurrencyChange: excluded,
    ...(excluded === 0 ? {} : { excludedNote: excludedNote(excluded, baseCurrency) }),
  }
}

const NOTHING_TO_COMPARE =
  'No earlier stored day can be compared, in the base currency of now. Do not estimate a change.'

const LEFT_OUT =
  'from and to are not the whole net worth: the holdings in notCompared are in neither. They had ' +
  'no price or exchange rate at one end, or a split makes the two not comparable.'

const DELETED = 'This holding was deleted since.'

const moverRow = ({ exists, holdingId, ...mover }: Mover & { readonly exists: boolean }) =>
  exists ? { holdingId, ...mover } : { ...mover, note: DELETED }

const netWorthChange = async (cms: KeyedCms, period: SummaryPeriod): Promise<unknown> => {
  const portfolio = await readPortfolio(cms, listAllHoldings(cms))
  const { baseCurrency, timeZone } = portfolio.settings
  const days = periodDays(period, dayIn(new Date(), timeZone))
  const change = await readPeriodChange(
    (path) => cms.read(path),
    { ...portfolio, holdings: portfolio.holdings.rows },
    days,
  )
  const about = { baseCurrency, period, firstDay: addDays(days.after, 1), lastDay: days.until }

  if (change === null) {
    return { ...about, change: null, note: NOTHING_TO_COMPARE }
  }

  const { up, down, leftOut, since, until, ...figures } = change

  return {
    ...about,
    change: { ...figures, comparedFrom: since, comparedTo: until },
    roseMost: up.map(moverRow),
    fellMost: down.map(moverRow),
    notCompared: leftOut.slice(0, MAX_LIMIT),
    holdingsNotCompared: leftOut.length,
    ...(leftOut.length === 0 ? {} : { note: LEFT_OUT }),
  }
}

export { HISTORY_DAYS, ISO_DAY, netWorthChange, netWorthHistory }
