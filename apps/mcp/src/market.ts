import {
  type Coverage,
  type CurrencyCode,
  coverageOf,
  type NetWorthFxRate,
  type NetWorthPrice,
  type PaidDividend,
  parseMarket,
  readLatestMarket,
  type StockSplit,
} from '@portfolio/shared'
import type { KeyedCms } from './cms'
import { asCurrency, type HoldingDoc, type Listed, listed } from './docs'
import { asIsoDate, asNumber } from './json'

const COUNT_ONLY = 1

interface Market {
  readonly prices: readonly NetWorthPrice[]
  readonly fxRates: readonly NetWorthFxRate[]
  readonly splits: ReadonlyMap<string, StockSplit>
  readonly dividends: ReadonlyMap<string, PaidDividend>
}

interface SnapshotPoint {
  readonly date: string
  readonly baseCurrency: CurrencyCode | null
  readonly totalValue: number
  readonly coverage: Coverage | null
  readonly unvaluedCount: number | null
  readonly observedAt: string | null
}

const pricedSymbols = (holdings: readonly HoldingDoc[]): readonly string[] => {
  const symbols = new Set<string>()

  for (const holding of holdings) {
    if (
      holding.closedAt === null &&
      holding.valuation === 'price-feed' &&
      holding.lifecycle !== 'delisted' &&
      holding.symbol !== null
    ) {
      symbols.add(holding.symbol)
    }
  }

  return [...symbols].sort()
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
          coverage: coverageOf(record['breakdown']),
          unvaluedCount: asNumber(record['unvaluedCount']),
          observedAt: asIsoDate(record['updatedAt']),
        },
      ]
}

const readMarket = async (cms: KeyedCms, symbols: readonly string[] | 'mine'): Promise<Market> => {
  const market = parseMarket(await readLatestMarket(cms.read, symbols))

  return { ...market, prices: [...market.prices.values()] }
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
