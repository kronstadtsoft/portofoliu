import {
  buildFxIndex,
  type CurrencyCode,
  type Held,
  pendingSplitOf,
  resolveConversion,
} from '@portfolio/shared'
import type { HoldingDoc } from './cms-docs.server'
import { type CmsReader, readAllPages } from './cms-read.server'
import type { Portfolio } from './portfolio.server'
import { type TransactionDoc, toTransaction } from './transactions'

/** Every entry, or those of one holding, latest first. */
export async function listTransactions(
  cms: CmsReader,
  holding: string | null = null,
): Promise<readonly TransactionDoc[]> {
  const { docs } = await readAllPages(cms, '/api/transactions', {
    depth: '0',
    sort: '-date,-id',
    ...(holding === null ? {} : { 'where[holding][equals]': holding }),
  })
  return docs.flatMap((doc) => {
    const entry = toTransaction(doc)
    return entry === null ? [] : [entry]
  })
}

type Rates = Pick<Portfolio, 'fxRates'>

/** The factor that turns an amount in `from` into `to` at the stored rates, or null without one. */
export function factorBetween(
  { fxRates }: Rates,
  from: CurrencyCode,
  to: CurrencyCode,
): number | null {
  const conversion = resolveConversion(from, to, buildFxIndex(fxRates, to))
  return conversion === undefined ? null : conversion.factor
}

/** The holding as its return needs it. A closed holding holds nothing, whatever it still records. */
export function heldOf(holding: HoldingDoc, portfolio: Portfolio): Held {
  const { breakdown, splits } = portfolio
  const valued = breakdown.holdings.find((entry) => entry.holdingId === holding.id)
  return {
    quantity: holding.closedAt === null ? holding.quantity : 0,
    splitPending: pendingSplitOf(holding, splits) !== undefined,
    valueIn: (currency) => {
      if (valued?.nativeCurrency === currency) {
        return valued.nativeValue
      }
      if (valued === undefined || valued.value === null) {
        return null
      }
      const factor = factorBetween(portfolio, breakdown.baseCurrency, currency)
      return factor === null ? null : valued.value * factor
    },
  }
}
