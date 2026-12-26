import { roundTo } from './conversion'
import { inBatches } from './inList'
import type { LedgerTransaction } from './ledgerTransactions'
import type { LatestMarket } from './market'
import { knownSplitsOf, pendingSplitOf, type SplitCandidate, type SplitHistory } from './splits'
import { MS_PER_DAY, utcDay } from './time'
import { isTrade } from './transactions'
import type { CurrencyCode } from './types'

const CENTS = 2

const QUANTITY_DIGITS = 8

/** Prices keep a dividend for about as long. Most arrive within two months of the day. */
const REMINDED_DAYS = 100

export interface PayingHolding extends SplitCandidate, SplitHistory {
  readonly id: number
  readonly name: string
  readonly quantity: number
  readonly unitMultiplier: number | null
  /** The latest day the member said not to record. */
  readonly dividendSkipped: string | null
}

/** A dividend that a holding has probably brought and nobody recorded. */
export interface UnrecordedDividend {
  readonly holdingId: number
  readonly name: string
  /** The first day on which a buyer no longer got it, as YYYY-MM-DD. */
  readonly day: string
  /** Null, all three, when the source gives no amount that can be trusted for the units held. */
  readonly perUnit: number | null
  readonly units: number | null
  /** Before tax. */
  readonly amount: number | null
  readonly currency: CurrencyCode
}

type Market = Pick<LatestMarket, 'dividends' | 'splits'>

/** Whether the ledger says nothing yet about the latest dividend of this holding's symbol. */
const latestOf = (holding: PayingHolding, { dividends, splits }: Market, today: string) => {
  const paid = holding.symbol === null ? undefined : dividends.get(holding.symbol)
  const oldest = utcDay(Date.parse(today) - REMINDED_DAYS * MS_PER_DAY)
  return paid === undefined ||
    holding.valuation !== 'price-feed' ||
    holding.closedAt !== null ||
    paid.day > today ||
    paid.day < oldest ||
    (holding.dividendSkipped ?? '').slice(0, paid.day.length) >= paid.day ||
    pendingSplitOf(holding, splits) !== undefined
    ? undefined
    : paid
}

/** The units held when the day began: the units of now, with every later trade taken back. */
const unitsBefore = (
  day: string,
  { quantity }: PayingHolding,
  entries: readonly LedgerTransaction[],
): number =>
  roundTo(
    entries
      .filter((entry) => isTrade(entry.type) && entry.day >= day)
      .reduce(
        (held, entry) => held + (entry.type === 'buy' ? -1 : 1) * (entry.quantity ?? 0),
        quantity,
      ),
    QUANTITY_DIGITS,
  )

/**
 * The dividends the member probably received and has not recorded, latest first. One recorded on or
 * after the day counts as this one, since a payment follows its day.
 */
export const unrecordedDividends = (
  holdings: readonly PayingHolding[],
  entries: readonly LedgerTransaction[],
  market: Market,
  today: string,
): readonly UnrecordedDividend[] =>
  holdings
    .flatMap((holding) => {
      const paid = latestOf(holding, market, today)
      const own = entries.filter(({ holdingId }) => holdingId === holding.id)
      if (
        paid === undefined ||
        own.some(({ type, day }) => type === 'dividend' && day >= paid.day) ||
        !(
          (holding.createdAt ?? paid.day).slice(0, paid.day.length) < paid.day ||
          own.some(({ type, day }) => isTrade(type) && day < paid.day)
        )
      ) {
        return []
      }
      const units = unitsBefore(paid.day, holding, own)
      if (units <= 0) {
        return []
      }
      // After a later split the units of now are not those the amount was paid on.
      const isSplitSince = knownSplitsOf(holding, market.splits).some(
        ({ at }) => utcDay(Date.parse(at)) >= paid.day,
      )
      const perUnit = isSplitSince ? null : paid.amount
      return [
        {
          holdingId: holding.id,
          name: holding.name,
          day: paid.day,
          perUnit,
          units: perUnit === null ? null : units,
          amount:
            perUnit === null
              ? null
              : roundTo(perUnit * units * (holding.unitMultiplier ?? 1), CENTS),
          currency: paid.currency,
        },
      ]
    })
    .sort(
      (one, other) => other.day.localeCompare(one.day) || one.name.localeCompare(other.name, 'en'),
    )

/**
 * The same, reading only the transactions it needs: none on most days. `read` gets the filter that
 * picks them.
 */
export const readUnrecordedDividends = async (
  read: (filter: Record<string, string>) => Promise<readonly LedgerTransaction[]>,
  holdings: readonly PayingHolding[],
  market: Market,
  today: string,
): Promise<readonly UnrecordedDividend[]> => {
  const paying = holdings.filter((holding) => latestOf(holding, market, today) !== undefined)
  const entries = await Promise.all(
    inBatches(paying.map(({ id }) => id)).map((ids) =>
      read({ 'where[holding][in]': ids.join(',') }),
    ),
  )
  return unrecordedDividends(paying, entries.flat(), market, today)
}
