import {
  type CurrencyCode,
  type NetWorthFxRate,
  type NetWorthHolding,
  type NetWorthPrice,
  toCurrencyCode,
} from '@portfolio/shared'
import type { FxRateDoc, HoldingDoc, PriceDoc, ResearchDoc } from './cmsTypes'

const toNetWorthHolding = (holding: HoldingDoc): NetWorthHolding => {
  const money = holding.manualValue
  const currency = money === null ? undefined : toCurrencyCode(money.currency ?? undefined)

  return {
    id: holding.id,
    name: holding.name,
    kind: holding.kind,
    valuation: holding.valuation,
    accountId: holding.account,
    symbol: holding.symbol,
    quantity: holding.quantity,
    unitMultiplier: holding.unitMultiplier,
    manualValue:
      money === null || currency === undefined
        ? null
        : { amount: money.amount ?? 0, currency, asOf: money.asOf },
    closedAt: holding.closedAt,
    lifecycle: holding.lifecycle,
  }
}

const toNetWorthPrice = (doc: PriceDoc): NetWorthPrice => ({
  symbol: doc.symbol,
  price: doc.price,
  currency: doc.currency,
  fetchedAt: doc.fetchedAt,
  checkedAt: doc.checkedAt,
  source: doc.source,
})

const toNetWorthFxRate = (base: CurrencyCode, doc: FxRateDoc): NetWorthFxRate => ({
  base,
  quote: doc.quote,
  rate: doc.rate,
  fetchedAt: doc.fetchedAt,
  checkedAt: doc.checkedAt,
})

const uniqueSorted = (symbols: readonly string[]): readonly string[] =>
  [...new Set(symbols.filter((symbol) => symbol !== ''))].sort()

const fetchable = (holding: HoldingDoc): boolean =>
  holding.valuation === 'price-feed' && holding.lifecycle !== 'delisted'

const symbolsToPrice = (holdings: readonly HoldingDoc[]): readonly string[] =>
  uniqueSorted(
    holdings.flatMap((holding) => (fetchable(holding) ? [holding.symbol?.trim() ?? ''] : [])),
  )

const symbolsWatched = (research: readonly ResearchDoc[]): readonly string[] =>
  uniqueSorted(research.map((note) => note.quoteSymbol.trim()))

const unionSymbols = (left: readonly string[], right: readonly string[]): readonly string[] =>
  uniqueSorted([...left, ...right])

const isNewer = (candidate: string, incumbent: string): boolean =>
  new Date(candidate).getTime() > new Date(incumbent).getTime()

export {
  isNewer,
  symbolsToPrice,
  symbolsWatched,
  toNetWorthFxRate,
  toNetWorthHolding,
  toNetWorthPrice,
  unionSymbols,
}
