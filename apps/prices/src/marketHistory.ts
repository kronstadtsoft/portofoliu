import {
  asArray,
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  CMS_ORIGIN,
  COMPARED_INDEXES,
  CURRENCY_CODES,
  currencySeries,
  type DaySeries,
  fetchText,
  INDEX_HISTORY_YEARS,
  MS_PER_DAY,
  parseJson,
} from '@portfolio/shared'
import { fetchYahooCloses } from '@portfolio/shared/quotes'
import { log } from './log'

const ENDPOINT = `${CMS_ORIGIN}/api/market-history`

const RATES_ENDPOINT = 'https://api.frankfurter.dev/v1/'

const WRITE_TIMEOUT_MS = 30_000

const DAY_LENGTH = 10

const DAYS_PER_YEAR = 366

/** Enough for any comparison, and a third less to store and send than the digits Yahoo gives. */
const DIGITS = 7

const ERROR_BODY_EXCERPT = 300

type NamedSeries = readonly [series: string, days: DaySeries]

const withoutNoise = (days: DaySeries): DaySeries =>
  Object.fromEntries(
    Object.entries(days).map(([day, value]) => [day, Number(value.toPrecision(DIGITS))]),
  )

const readIndexes = async (): Promise<readonly NamedSeries[]> => {
  const found = await Promise.all(
    COMPARED_INDEXES.map(async ({ series, symbol, currency }) => ({
      series,
      days: await fetchYahooCloses(symbol, currency, INDEX_HISTORY_YEARS),
    })),
  )

  return found.flatMap(({ series, days }) => (days === null ? [] : [[series, days] as const]))
}

const readRates = async (now: Date): Promise<readonly NamedSeries[]> => {
  const from = new Date(now.getTime() - INDEX_HISTORY_YEARS * DAYS_PER_YEAR * MS_PER_DAY)
  const response = await fetchText(
    `${RATES_ENDPOINT}${from.toISOString().slice(0, DAY_LENGTH)}..`,
    'application/json',
    'frankfurter',
  )
  const table = response.ok ? asRecord(asRecord(parseJson(response.body))?.['rates']) : undefined
  const days = Object.entries(table ?? {})

  return CURRENCY_CODES.flatMap((currency) => {
    const rates = days.flatMap(([day, row]) => {
      const rate = asFiniteNumber(asRecord(row)?.[currency])

      return rate === undefined ? [] : [[day, rate] as const]
    })

    return rates.length === 0
      ? []
      : [[currencySeries(currency), Object.fromEntries(rates)] as const]
  })
}

const storedIds = (payload: unknown): ReadonlyMap<string, number> =>
  new Map(
    (asArray(asRecord(payload)?.['docs']) ?? []).flatMap((doc) => {
      const record = asRecord(doc)
      const series = asNonEmptyString(record?.['series'])
      const id = asFiniteNumber(record?.['id'])

      return series === undefined || id === undefined ? [] : [[series, id] as const]
    }),
  )

interface HistoryResult {
  readonly written: readonly string[]
  /** Series no source answered for tonight. The row of the night before stays. */
  readonly missing: readonly string[]
}

/**
 * Writes every daily series again. A source that fails keeps its old row, and a comparison leaves
 * the index out once that row is too old, so one bad night is not worth waking anyone for.
 */
const writeMarketHistory = async (
  cms: Fetcher,
  apiKey: string,
  now: Date,
): Promise<HistoryResult> => {
  const send = async (method: string, path: string, body?: unknown): Promise<unknown> => {
    const response = await cms.fetch(`${ENDPOINT}${path}`, {
      method,
      headers: { authorization: `users API-Key ${apiKey}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await response.text()

    if (!response.ok) {
      throw new Error(
        `${method} /api/market-history answered ${response.status}: ${text.slice(0, ERROR_BODY_EXCERPT)}`,
      )
    }

    return parseJson(text)
  }

  const [indexes, rates, stored] = await Promise.all([
    readIndexes(),
    readRates(now),
    send('GET', '?depth=0&limit=100&select[series]=true'),
  ])
  const found = [...indexes, ...rates].filter(([, days]) => Object.keys(days).length > 0)

  if (found.length === 0) {
    throw new Error('no source answered with an index or a rate')
  }

  const ids = storedIds(stored)

  for (const [series, days] of found) {
    const id = ids.get(series)
    const body = { series, days: withoutNoise(days) }

    await (id === undefined ? send('POST', '', body) : send('PATCH', `/${id}`, body))
  }

  const written = found.map(([series]) => series)
  const missing = COMPARED_INDEXES.map(({ series }) => series).filter(
    (series) => !written.includes(series),
  )

  if (missing.length > 0) {
    log('warn', 'an index had no history tonight', { missing })
  }

  return { written, missing }
}

export { writeMarketHistory }
