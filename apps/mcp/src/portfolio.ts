import {
  type AllocationTargets,
  BASE_CURRENCY_CHANGED,
  type CurrencyCode,
  computeNetWorth,
  currenciesInPlay,
  type DailyMovementResult,
  type DayTotal,
  dailyMovement,
  distanceFromTargets,
  type HoldingValuation,
  type NetWorthBreakdown,
  type NetWorthFxRate,
  type NetWorthHolding,
  type PaidDividend,
  previousDayClose,
  type StockSplit,
} from '@portfolio/shared'
import type { KeyedCms } from './cms'
import {
  type HoldingDoc,
  type Listed,
  listOpenHoldings,
  readSettings,
  type SettingsDoc,
} from './docs'
import {
  comparableTo,
  listSnapshots,
  pricedSymbols,
  readMarket,
  type SnapshotPoint,
} from './market'

const SNAPSHOT_DAYS = 30

const PERCENT = 100

const SHARE_PRECISION = 2

interface Portfolio {
  readonly settings: SettingsDoc
  readonly holdings: Listed<HoldingDoc>
  readonly breakdown: NetWorthBreakdown
  readonly fxRates: readonly NetWorthFxRate[]
  readonly quotesInPlay: readonly CurrencyCode[]
  readonly splits: ReadonlyMap<string, StockSplit>
  readonly dividends: ReadonlyMap<string, PaidDividend>
}

const toNetWorthHolding = (holding: HoldingDoc): NetWorthHolding => {
  const money = holding.manualValue

  return {
    id: holding.id,
    name: holding.name,
    kind: holding.kind,
    valuation: holding.valuation,
    accountId: holding.accountId,
    symbol: holding.symbol,
    quantity: holding.quantity,
    unitMultiplier: holding.unitMultiplier,
    manualValue:
      money === null || money.currency === null
        ? null
        : { amount: money.amount, currency: money.currency, asOf: money.asOf },
    closedAt: holding.closedAt,
    lifecycle: holding.lifecycle,
  }
}

const readPortfolio = async (
  cms: KeyedCms,
  listing: Promise<Listed<HoldingDoc>> = listOpenHoldings(cms),
): Promise<Portfolio> => {
  const [settings, holdings, market] = await Promise.all([
    readSettings(cms),
    listing,
    readMarket(cms, 'mine'),
  ])
  const { baseCurrency } = settings
  const rows = holdings.rows.map(toNetWorthHolding)
  const symbols = pricedSymbols(holdings.rows)
  const quotesInPlay = currenciesInPlay(market.prices, rows, baseCurrency, new Set(symbols))

  return {
    settings,
    holdings,
    fxRates: market.fxRates,
    quotesInPlay,
    splits: market.splits,
    dividends: market.dividends,
    breakdown: computeNetWorth({
      baseCurrency,
      holdings: rows,
      prices: market.prices,
      fxRates: market.fxRates,
      thresholds: {
        priceStaleAfterMinutes: settings.priceStaleAfterMinutes,
        fxStaleAfterHours: settings.fxStaleAfterHours,
        manualValueStaleAfterDays: settings.manualValueStaleAfterDays,
      },
      asOf: new Date(),
    }),
  }
}

const rounded = (value: number, digits: number): number => {
  const scale = 10 ** digits

  return Math.round(value * scale) / scale
}

const movementFor = (
  today: DayTotal,
  snapshots: readonly SnapshotPoint[],
  baseCurrency: CurrencyCode,
  asOf: string,
): Pick<DailyMovementResult, 'movement' | 'note'> => {
  const at = new Date(asOf)
  const baseline = previousDayClose(snapshots.filter(comparableTo(baseCurrency)), at)

  if (baseline === null && previousDayClose(snapshots, at) !== null) {
    return { movement: null, note: BASE_CURRENCY_CHANGED }
  }

  return dailyMovement(today, baseline)
}

const targetRows = (breakdown: NetWorthBreakdown, targets: AllocationTargets | null) => {
  const rows = targets === null ? null : distanceFromTargets(breakdown.byKind, targets)
  return (
    rows?.map((row) => ({
      category: row.key,
      targetPct: row.target,
      sharePct: rounded(row.share, SHARE_PRECISION),
      overByPct: rounded(row.points, SHARE_PRECISION),
      overByAmount: rounded(row.amount, SHARE_PRECISION),
    })) ?? null
  )
}

const summarize = async (cms: KeyedCms) => {
  const [{ breakdown, settings }, snapshots] = await Promise.all([
    readPortfolio(cms),
    listSnapshots(cms, SNAPSHOT_DAYS),
  ])
  const daily = movementFor(breakdown, snapshots.rows, settings.baseCurrency, breakdown.asOf)

  return {
    baseCurrency: settings.baseCurrency,
    asOf: breakdown.asOf,
    grossAssets: breakdown.grossAssets,
    totalLiabilities: breakdown.totalLiabilities,
    netWorth: breakdown.netWorth,
    byKind: breakdown.byKind.map((entry) => ({
      kind: entry.kind,
      value: entry.value,
      sharePct: entry.share === null ? null : rounded(entry.share * PERCENT, SHARE_PRECISION),
    })),
    targets: targetRows(breakdown, settings.targets),
    openHoldings: breakdown.valuedCount + breakdown.unvaluedCount,
    valuedCount: breakdown.valuedCount,
    unvaluedCount: breakdown.unvaluedCount,
    staleCount: breakdown.staleCount,
    issues: breakdown.issues,
    movement: daily.movement,
    movementNote: daily.note,
  }
}

const valuationOf = (breakdown: NetWorthBreakdown): ReadonlyMap<number, HoldingValuation> =>
  new Map(breakdown.holdings.map((valuation) => [valuation.holdingId, valuation]))

export { readPortfolio, summarize, valuationOf }
