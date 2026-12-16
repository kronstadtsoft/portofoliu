import {
  CURRENCY_CODES,
  type CurrencyCode,
  chunks,
  type NetWorthFxRate,
  type NetWorthPrice,
} from '@portfolio/shared'
import type { KeyedCms } from './cms'
import { asCurrency, type HoldingDoc, type Listed, listed, readPage } from './docs'
import { asIsoDate, asNumber, asText, docsOf, totalOf } from './json'

const MEMBER_SYMBOL_BATCH = 25

const LATEST_PAGE_FACTOR = 10

const UNKNOWN_TOTAL = Number.POSITIVE_INFINITY

const COUNT_ONLY = 1

const STORED_FX_PAGE = CURRENCY_CODES.length * LATEST_PAGE_FACTOR

interface LatestPage<T> {
  readonly rows: readonly T[]
  readonly whole: boolean
}

interface Market<T> {
  readonly rows: readonly T[]
  readonly refused: readonly string[]
}

interface StoredRates extends Market<NetWorthFxRate> {
  readonly truncated: boolean
}

interface SnapshotPoint {
  readonly date: string
  readonly baseCurrency: CurrencyCode | null
  readonly totalValue: number
  readonly unvaluedCount: number | null
  readonly observedAt: string | null
}

const firstPerKey = <T>(rows: readonly T[], keyOf: (row: T) => string): ReadonlyMap<string, T> => {
  const latest = new Map<string, T>()

  for (const row of rows) {
    const key = keyOf(row)

    if (!latest.has(key)) {
      latest.set(key, row)
    }
  }

  return latest
}

const pricedSymbols = (holdings: readonly HoldingDoc[]): readonly string[] => {
  const symbols = new Set<string>()

  for (const holding of holdings) {
    if (
      holding.closedAt === null &&
      holding.valuation === 'price-feed' &&
      holding.symbol !== null
    ) {
      symbols.add(holding.symbol)
    }
  }

  return [...symbols].sort()
}

const toPrice = (record: Record<string, unknown>): readonly NetWorthPrice[] => {
  const symbol = asText(record['symbol'])
  const price = asNumber(record['price'])
  const currency = asCurrency(record['currency'])
  const fetchedAt = asIsoDate(record['fetchedAt'])
  const checkedAt = asIsoDate(record['checkedAt'])

  return symbol === null ||
    price === null ||
    currency === null ||
    fetchedAt === null ||
    checkedAt === null
    ? []
    : [{ symbol, price, currency, fetchedAt, checkedAt, source: asText(record['source']) }]
}

const toFxRateOn =
  (base: CurrencyCode) =>
  (record: Record<string, unknown>): readonly NetWorthFxRate[] => {
    const quote = asCurrency(record['quote'])
    const rate = asNumber(record['rate'])
    const fetchedAt = asIsoDate(record['fetchedAt'])
    const checkedAt = asIsoDate(record['checkedAt'])

    return quote === null || rate === null || fetchedAt === null || checkedAt === null
      ? []
      : [{ base: asCurrency(record['base']) ?? base, quote, rate, fetchedAt, checkedAt }]
  }

const toSnapshot = (record: Record<string, unknown>): readonly SnapshotPoint[] => {
  const date = asIsoDate(record['date'])
  const totalValue = asNumber(record['totalValue'])

  return date === null || totalValue === null
    ? []
    : [
        {
          date,
          baseCurrency: asCurrency(record['baseCurrency']),
          totalValue,
          unvaluedCount: asNumber(record['unvaluedCount']),
          observedAt: asIsoDate(record['updatedAt']),
        },
      ]
}

const latestPage = <T>(
  payload: unknown,
  read: (record: Record<string, unknown>) => readonly T[],
): LatestPage<T> => {
  const docs = docsOf(payload)

  return { rows: docs.flatMap(read), whole: totalOf(payload, UNKNOWN_TOTAL) <= docs.length }
}

const followed = async <T>(key: string, one: () => Promise<readonly T[]>): Promise<Market<T>> => {
  try {
    return { rows: await one(), refused: [] }
  } catch {
    return { rows: [], refused: [key] }
  }
}

const latestWithFallback = async <K extends string, T>(
  keys: readonly K[],
  pageOf: (batch: readonly K[]) => Promise<LatestPage<T>>,
  keyOf: (row: T) => string,
  one: (key: K) => Promise<readonly T[]>,
): Promise<Market<T>> => {
  const batched = new Map<string, T>()
  const missing: K[] = []

  for (const batch of chunks([...new Set(keys)], MEMBER_SYMBOL_BATCH)) {
    const page = await pageOf(batch)
    const latest = firstPerKey(page.rows, keyOf)

    for (const [key, row] of latest) {
      batched.set(key, row)
    }

    if (!page.whole) {
      missing.push(...batch.filter((key) => !latest.has(key)))
    }
  }

  const recovered = await Promise.all(missing.map((key) => followed(key, () => one(key))))

  return {
    rows: [...batched.values(), ...recovered.flatMap((attempt) => attempt.rows)],
    refused: recovered.flatMap((attempt) => attempt.refused),
  }
}

const latestPriceFor = async (cms: KeyedCms, symbol: string): Promise<readonly NetWorthPrice[]> => {
  const payload = await readPage(cms, '/api/prices', {
    'where[symbol][equals]': symbol,
    sort: '-fetchedAt',
    limit: '1',
  })

  return docsOf(payload).flatMap(toPrice)
}

const latestPrices = (cms: KeyedCms, symbols: readonly string[]): Promise<Market<NetWorthPrice>> =>
  latestWithFallback(
    symbols,
    async (batch) =>
      latestPage(
        await readPage(cms, '/api/prices', {
          'where[symbol][in]': batch.join(','),
          sort: '-fetchedAt',
          limit: String(batch.length * LATEST_PAGE_FACTOR),
        }),
        toPrice,
      ),
    (price) => price.symbol,
    (symbol) => latestPriceFor(cms, symbol),
  )

const fxRatePage = (
  cms: KeyedCms,
  base: CurrencyCode,
  params: Record<string, string>,
): Promise<unknown> =>
  readPage(cms, '/api/fx-rates', { ...params, 'where[base][equals]': base, sort: '-fetchedAt' })

const latestFxRateFor = async (
  cms: KeyedCms,
  base: CurrencyCode,
  quote: CurrencyCode,
): Promise<readonly NetWorthFxRate[]> => {
  const payload = await fxRatePage(cms, base, { 'where[quote][equals]': quote, limit: '1' })

  return docsOf(payload).flatMap(toFxRateOn(base))
}

const latestFxRates = (
  cms: KeyedCms,
  base: CurrencyCode,
  quotes: readonly CurrencyCode[],
): Promise<Market<NetWorthFxRate>> =>
  latestWithFallback(
    quotes,
    async (batch) =>
      latestPage(
        await fxRatePage(cms, base, {
          'where[quote][in]': batch.join(','),
          limit: String(batch.length * LATEST_PAGE_FACTOR),
        }),
        toFxRateOn(base),
      ),
    (rate) => rate.quote,
    (quote) => latestFxRateFor(cms, base, quote),
  )

const storedFxRates = async (cms: KeyedCms, base: CurrencyCode): Promise<StoredRates> => {
  const payload = await fxRatePage(cms, base, { limit: String(STORED_FX_PAGE) })
  const page = latestPage(payload, toFxRateOn(base))
  const latest = firstPerKey(page.rows, (rate) => rate.quote)

  return { rows: [...latest.values()], refused: [], truncated: !page.whole }
}

const listSnapshots = (
  cms: KeyedCms,
  limit: number,
  where: Record<string, string> = {},
): Promise<Listed<SnapshotPoint>> =>
  listed(cms, '/api/snapshots', { ...where, sort: '-date', limit: String(limit) }, toSnapshot)

const countSnapshots = async (cms: KeyedCms, where: Record<string, string>): Promise<number> =>
  (await listSnapshots(cms, COUNT_ONLY, where)).total

const comparableTo =
  (currency: CurrencyCode) =>
  (point: SnapshotPoint): boolean =>
    point.baseCurrency === currency || point.baseCurrency === null

const inBaseCurrency = (currency: CurrencyCode): Record<string, string> => ({
  'where[or][0][baseCurrency][equals]': currency,
  'where[or][1][baseCurrency][exists]': 'false',
})

export type { Market, SnapshotPoint, StoredRates }
export {
  comparableTo,
  countSnapshots,
  inBaseCurrency,
  latestFxRates,
  latestPrices,
  listSnapshots,
  pricedSymbols,
  STORED_FX_PAGE,
  storedFxRates,
}
