import type { LedgerTransaction } from './ledgerTransactions'
import { yearBefore } from './time'
import { isIncome } from './transactions'
import type { CurrencyCode } from './types'

export interface ReceivedIncome {
  /** Received in the twelve months up to today, in the base currency at today's rates. */
  readonly lastYear: number
  /** The latest year first. */
  readonly byYear: readonly {
    readonly year: string
    readonly amount: number
    /** The tax withheld, or null when none of its entries says. It is not in `amount`. */
    readonly tax: number | null
  }[]
  /** In the last twelve months, the largest first. */
  readonly byHolding: readonly { readonly holdingId: number; readonly amount: number }[]
  /** Entries left out because no rate for their currency is stored. */
  readonly unconverted: number
}

const sumBy = <Key>(
  entries: readonly { readonly key: Key; readonly amount: number }[],
): ReadonlyMap<Key, number> => {
  const sums = new Map<Key, number>()
  for (const { key, amount } of entries) {
    sums.set(key, (sums.get(key) ?? 0) + amount)
  }
  return sums
}

/** The dividends and interest the member recorded, or null when there are none. */
export const receivedIncome = (
  transactions: readonly LedgerTransaction[],
  factorOf: (currency: CurrencyCode) => number | null,
  today: string,
): ReceivedIncome | null => {
  // An entry can be dated tomorrow, for a member whose day has already begun.
  const received = transactions.filter(({ type, day }) => isIncome(type) && day <= today)
  if (received.length === 0) {
    return null
  }
  const converted = received.flatMap((entry) => {
    const factor = factorOf(entry.currency)
    return factor === null
      ? []
      : [
          {
            ...entry,
            amount: entry.amount * factor,
            taxWithheld: entry.taxWithheld === null ? null : entry.taxWithheld * factor,
          },
        ]
  })
  const after = yearBefore(today)
  const recent = converted.filter(({ day }) => day > after)
  const byYear = sumBy(converted.map(({ day, amount }) => ({ key: day.slice(0, 4), amount })))
  const taxByYear = sumBy(
    converted.flatMap(({ day, taxWithheld }) =>
      taxWithheld === null ? [] : [{ key: day.slice(0, 4), amount: taxWithheld }],
    ),
  )
  const byHolding = sumBy(recent.map(({ holdingId, amount }) => ({ key: holdingId, amount })))
  return {
    lastYear: recent.reduce((sum, { amount }) => sum + amount, 0),
    byYear: [...byYear]
      .sort(([left], [right]) => right.localeCompare(left))
      .map(([year, amount]) => ({ year, amount, tax: taxByYear.get(year) ?? null })),
    byHolding: [...byHolding]
      .sort(([, left], [, right]) => right - left)
      .map(([holdingId, amount]) => ({ holdingId, amount })),
    unconverted: received.length - converted.length,
  }
}
