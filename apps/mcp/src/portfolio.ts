import {
  BASE_CURRENCY_CHANGED,
  type CurrencyCode,
  computeNetWorth,
  currenciesInPlay,
  type DailyMovementResult,
  dailyMovement,
  type HoldingValuation,
  type NetWorthBreakdown,
  type NetWorthFxRate,
  type NetWorthHolding,
  previousDayClose,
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
  latestFxRates,
  latestPrices,
  listSnapshots,
  type Market,
  pricedSymbols,
  type SnapshotPoint,
} from './market'

const SNAPSHOT_DAYS = 30

const PERCENT = 100

const SHARE_PRECISION = 2

interface Portfolio {
  readonly settings: SettingsDoc
  readonly holdings: Listed<HoldingDoc>
  readonly breakdown: NetWorthBreakdown
  readonly fxRates: Market<NetWorthFxRate>
  readonly quotesInPlay: readonly CurrencyCode[]
  readonly lookupNote: string | null
}

const refusedPricesNote = (symbols: readonly string[]): string =>
  `Portofoliu refused the follow-up read for the stored price of ${symbols.join(', ')}, so ` +
  'those positions are reported here as missing-price. That is a refused read, not proof ' +
  'that no stored price exists: do not tell the member the price is gone, and ask again in ' +
  'a moment.'

const refusedRatesNote = (base: string, quotes: readonly string[]): string =>
  `Portofoliu refused the follow-up read for the stored ${base} rate against ` +
  `${quotes.join(', ')}, so anything held in those currencies is reported here as ` +
  'missing-fx. That is a refused read, not proof that no stored rate exists. Ask again in ' +
  'a moment.'

const lookupNoteFor = (
  base: string,
  symbols: readonly string[],
  quotes: readonly string[],
): string | null => {
  const notes = [
    ...(symbols.length === 0 ? [] : [refusedPricesNote(symbols)]),
    ...(quotes.length === 0 ? [] : [refusedRatesNote(base, quotes)]),
  ]

  return notes.length === 0 ? null : notes.join(' ')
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
  const [settings, holdings] = await Promise.all([readSettings(cms), listing])
  const { baseCurrency } = settings
  const rows = holdings.rows.map(toNetWorthHolding)
  const symbols = pricedSymbols(holdings.rows)
  const prices = await latestPrices(cms, symbols)
  const quotesInPlay = currenciesInPlay(prices.rows, rows, baseCurrency, new Set(symbols))
  const fxRates = await latestFxRates(cms, baseCurrency, quotesInPlay)

  return {
    settings,
    holdings,
    fxRates,
    quotesInPlay,
    lookupNote: lookupNoteFor(baseCurrency, prices.refused, fxRates.refused),
    breakdown: computeNetWorth({
      baseCurrency,
      holdings: rows,
      prices: prices.rows,
      fxRates: fxRates.rows,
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
  totalValue: number,
  snapshots: readonly SnapshotPoint[],
  baseCurrency: CurrencyCode,
  asOf: string,
): DailyMovementResult => {
  const at = new Date(asOf)
  const baseline = previousDayClose(snapshots.filter(comparableTo(baseCurrency)), at)

  if (baseline === null && previousDayClose(snapshots, at) !== null) {
    return { movement: null, note: BASE_CURRENCY_CHANGED }
  }

  return dailyMovement(totalValue, baseline)
}

const summarize = async (cms: KeyedCms) => {
  const { breakdown, settings, lookupNote } = await readPortfolio(cms)
  const snapshots = await listSnapshots(cms, SNAPSHOT_DAYS)
  const daily = movementFor(
    breakdown.netWorth,
    snapshots.rows,
    settings.baseCurrency,
    breakdown.asOf,
  )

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
    openHoldings: breakdown.valuedCount + breakdown.unvaluedCount,
    valuedCount: breakdown.valuedCount,
    unvaluedCount: breakdown.unvaluedCount,
    staleCount: breakdown.staleCount,
    issues: breakdown.issues,
    movement: daily.movement,
    movementNote: daily.note,
    lookupNote,
  }
}

const valuationOf = (breakdown: NetWorthBreakdown): ReadonlyMap<number, HoldingValuation> =>
  new Map(breakdown.holdings.map((valuation) => [valuation.holdingId, valuation]))

export { readPortfolio, summarize, valuationOf }
