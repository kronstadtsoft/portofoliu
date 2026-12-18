import {
  type CurrencyCode,
  type NetWorthFxRate,
  type NetWorthPrice,
  readLatestMarket,
} from '@portfolio/shared'
import type { KeyedCms } from './cms'
import { asCurrency, type HoldingDoc, type Listed, listed } from './docs'
import { asIsoDate, asNumber, asText } from './json'

const COUNT_ONLY = 1

interface Market {
  readonly prices: readonly NetWorthPrice[]
  readonly fxRates: readonly NetWorthFxRate[]
}

interface SnapshotPoint {
  readonly date: string
  readonly baseCurrency: CurrencyCode | null
  readonly totalValue: number
  readonly unvaluedCount: number | null
  readonly observedAt: string | null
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

const toFxRate = (record: Record<string, unknown>): readonly NetWorthFxRate[] => {
  const base = asCurrency(record['base'])
  const quote = asCurrency(record['quote'])
  const rate = asNumber(record['rate'])
  const fetchedAt = asIsoDate(record['fetchedAt'])
  const checkedAt = asIsoDate(record['checkedAt'])

  return base === null ||
    quote === null ||
    rate === null ||
    fetchedAt === null ||
    checkedAt === null
    ? []
    : [{ base, quote, rate, fetchedAt, checkedAt }]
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

const readMarket = async (cms: KeyedCms, symbols: readonly string[] | 'mine'): Promise<Market> => {
  const rows = await readLatestMarket(cms.read, symbols)

  return { prices: rows.prices.flatMap(toPrice), fxRates: rows.fxRates.flatMap(toFxRate) }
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

export type { Market, SnapshotPoint }
export { comparableTo, countSnapshots, inBaseCurrency, listSnapshots, pricedSymbols, readMarket }
