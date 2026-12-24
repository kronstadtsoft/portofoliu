import {
  asFiniteNumber,
  asRecord,
  COMPARED_INDEXES,
  CURRENCY_CODES,
  currencySeries,
  type DaySeries,
  fetchText,
  INDEX_HISTORY_YEARS,
  MS_PER_DAY,
  parseJson,
  utcDay,
} from '@portfolio/shared'
import { fetchYahooCloses } from '@portfolio/shared/quotes'
import { type CmsClient, createCmsClient } from './cms'
import { FRANKFURTER_ORIGIN } from './fx'
import { log } from './log'
import { CMS_WRITE_CONCURRENCY, mapLimited } from './pool'

const DAYS_PER_YEAR = 366

/** Ten years of rates in one answer take longer than one day of them. */
const RATES_TIMEOUT_MS = 30_000

/** Enough for any comparison, and a third less to store and send than the digits Yahoo gives. */
const DIGITS = 7

const RATED = CURRENCY_CODES.filter((currency) => currency !== 'EUR')

const EXPECTED = [...COMPARED_INDEXES.map(({ series }) => series), ...RATED.map(currencySeries)]

type NamedSeries = readonly [series: string, days: DaySeries]

const withoutNoise = (days: DaySeries): DaySeries =>
  Object.fromEntries(
    Object.entries(days).map(([day, value]) => [day, Number(value.toPrecision(DIGITS))]),
  )

const readIndexes = async (): Promise<readonly NamedSeries[]> =>
  Promise.all(
    COMPARED_INDEXES.map(
      async ({ series, symbol, currency }) =>
        [series, (await fetchYahooCloses(symbol, currency, INDEX_HISTORY_YEARS)) ?? {}] as const,
    ),
  )

const readRates = async (now: Date): Promise<readonly NamedSeries[]> => {
  const from = utcDay(now.getTime() - INDEX_HISTORY_YEARS * DAYS_PER_YEAR * MS_PER_DAY)
  const response = await fetchText(
    `${FRANKFURTER_ORIGIN}/${from}..?symbols=${RATED.join(',')}`,
    'application/json',
    'frankfurter',
    RATES_TIMEOUT_MS,
  )
  const table = response.ok ? asRecord(asRecord(parseJson(response.body))?.['rates']) : undefined
  const days = Object.entries(table ?? {})

  return RATED.map((currency) => [
    currencySeries(currency),
    Object.fromEntries(
      days.flatMap(([day, row]) => {
        const rate = asFiniteNumber(asRecord(row)?.[currency])

        return rate === undefined ? [] : [[day, rate] as const]
      }),
    ),
  ])
}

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
  cms: Pick<CmsClient, 'listHistoryIds' | 'writeHistory'>,
  now: Date,
): Promise<HistoryResult> => {
  const [indexes, rates, ids] = await Promise.all([
    readIndexes(),
    readRates(now),
    cms.listHistoryIds(),
  ])
  const found = [...indexes, ...rates].filter(([, days]) => Object.keys(days).length > 0)

  if (found.length === 0) {
    throw new Error('no source answered with an index or a rate')
  }

  await mapLimited(found, CMS_WRITE_CONCURRENCY, ([series, days]) =>
    cms.writeHistory(ids.get(series), series, withoutNoise(days)),
  )

  const written = found.map(([series]) => series)
  const missing = EXPECTED.filter((series) => !written.includes(series))

  if (missing.length > 0) {
    log('warn', 'some daily series had no source tonight', { missing })
  }

  return { written, missing }
}

const refreshMarketHistory = (cms: Fetcher, apiKey: string): Promise<HistoryResult> =>
  writeMarketHistory(createCmsClient(cms, apiKey), new Date())

export { refreshMarketHistory, writeMarketHistory }
