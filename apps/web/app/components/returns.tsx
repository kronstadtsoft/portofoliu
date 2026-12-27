import { type IndexReturn, type Performance, readFromFund } from '@portfolio/shared'
import type { ReactNode } from 'react'
import { formatSignedPct, rounded } from '../lib/formats'
import { HEAD_ROW } from './table'
import { Money, toneFor } from './ui'

/** An amount gained or lost, with its sign and tone. */
export function Gained({ amount, currency }: { amount: number; currency: string }) {
  return (
    <span className={toneFor(amount, 2)}>
      {rounded(amount, 2) > 0 ? '+' : ''}
      <Money amount={amount} currency={currency} />
    </span>
  )
}

function ReturnRow({
  children,
  total,
  rate,
  currency,
}: {
  children: ReactNode
  total: number
  rate: number | null
  currency: string
}) {
  return (
    <tr className="border-hairline border-b">
      <th scope="row" className="py-2 text-left font-normal">
        {children}
      </th>
      <td className="figure py-2 pl-3 text-right">{rate === null ? '—' : formatSignedPct(rate)}</td>
      <td className="figure py-2 pl-3 text-right">
        <Gained amount={total} currency={currency} />
      </td>
    </tr>
  )
}

/** Says which of the indexes shown carry the costs of a fund, since some are read from one. */
function fundNote(shown: readonly IndexReturn[]): string {
  const read = readFromFund(shown)
  return read.length === 0
    ? ''
    : `${new Intl.ListFormat('en').format(read)} ${read.length === 1 ? 'is' : 'are'} read from a fund, so its costs are included. `
}

/** What the same amounts, on the same days, would have made in an index. */
export function IndexPanel({
  subject,
  performance,
  indexes,
}: {
  subject: string
  performance: Pick<Performance, 'currency' | 'total' | 'rate' | 'yearly'>
  indexes: readonly IndexReturn[]
}) {
  const { currency, total, rate, yearly } = performance
  if (indexes.length === 0) {
    return null
  }
  return (
    <section aria-label="The same money in an index" className="space-y-3">
      <h2 className="font-display text-xl font-medium tracking-tightest">
        The same money in an index
      </h2>
      <table className="w-full text-sm">
        <thead>
          <tr className={HEAD_ROW}>
            <th scope="col" className="py-2 font-medium">
              Index
            </th>
            <th scope="col" className="py-2 pl-3 text-right font-medium">
              {yearly ? 'Return per year' : 'Return'}
            </th>
            <th scope="col" className="py-2 pl-3 text-right font-medium">
              Gained in total
            </th>
          </tr>
        </thead>
        <tbody>
          <ReturnRow total={total} rate={rate} currency={currency}>
            <strong>{subject}</strong>
          </ReturnRow>
          {indexes.map(({ series, name, ...made }) => (
            <ReturnRow key={series} {...made} currency={currency}>
              {name}
            </ReturnRow>
          ))}
        </tbody>
      </table>
      <p className="text-ink-soft text-xs">
        Each amount you paid or received goes in or out of the index on the same day, dividends
        reinvested. {fundNote(indexes)}An index is left out when it has no prices for those days, or
        could not have paid what you took out. A comparison with the past, not advice.
      </p>
    </section>
  )
}
