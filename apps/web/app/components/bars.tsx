import type { ReactNode } from 'react'
import { rich } from '../i18n/text'
import { Money } from './ui'

const BAR_HEADROOM = 1.12

export function barScale(values: readonly number[]): number {
  return Math.max(...values) * BAR_HEADROOM
}

export function barPct(value: number, scale: number): string {
  return `${((value / scale) * 100).toFixed(2)}%`
}

export function BarLegend({ children }: { children: ReactNode }) {
  return (
    <div className="mt-3.5 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs text-ink-soft">
      {children}
    </div>
  )
}

export function MarginBar({
  price,
  priceCurrency,
  value,
  valueCurrency,
  valueLabel,
}: {
  price: number
  priceCurrency: string
  value: number
  valueCurrency: string
  valueLabel: string
}) {
  const scale = barScale([price, value])
  return (
    <div>
      <div aria-hidden={true} className="relative h-2.5 rounded-full bg-hairline">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-accent"
          style={{ width: barPct(price, scale) }}
        />
        <span
          className="absolute -top-1.5 h-5.5 w-px bg-ink"
          style={{ left: barPct(value, scale) }}
        />
      </div>
      <BarLegend>
        <span className="inline-flex items-center gap-2">
          {rich('{span}Latest price {money}', {
            span: <span aria-hidden={true} className="h-2 w-3.5 rounded-full bg-accent" />,
            money: (
              <Money market={true} amount={price} currency={priceCurrency} className="text-ink" />
            ),
          })}
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden={true} className="h-3.5 w-px bg-ink" />
          {valueLabel}{' '}
          <Money market={true} amount={value} currency={valueCurrency} className="text-ink" />
        </span>
      </BarLegend>
    </div>
  )
}

export function ZoneEdges({
  low,
  high,
  currency,
}: {
  low: number | null
  high: number | null
  currency: string
}) {
  if (low === null) {
    return (
      <span>
        {rich('up to {money}', {
          money: (
            <Money market={true} amount={high ?? 0} currency={currency} className="text-ink" />
          ),
        })}
      </span>
    )
  }
  if (high === null) {
    return (
      <span>
        {rich('from {money}', {
          money: <Money market={true} amount={low} currency={currency} className="text-ink" />,
        })}
      </span>
    )
  }
  return (
    <span>
      {rich('{money} to {money2}', {
        money: <Money market={true} amount={low} currency={currency} className="text-ink" />,
        money2: <Money market={true} amount={high} currency={currency} className="text-ink" />,
      })}
    </span>
  )
}

export function BuyZoneBand({
  price,
  low,
  high,
  currency,
}: {
  price: number
  low: number | null
  high: number | null
  currency: string
}) {
  const scale = barScale([price, high ?? low ?? price])
  const from = low ?? 0
  const to = high ?? scale
  return (
    <div>
      <div aria-hidden={true} className="relative h-2.5 rounded-full bg-hairline">
        <div
          className="absolute inset-y-0 rounded-full bg-accent"
          style={{ left: barPct(from, scale), width: barPct(to - from, scale) }}
        />
        <span
          className="absolute -top-1.5 h-5.5 w-px bg-ink"
          style={{ left: barPct(price, scale) }}
        />
      </div>
      <BarLegend>
        <span className="inline-flex items-center gap-2">
          {rich('{span}Buy zone {zoneEdges}', {
            span: <span aria-hidden={true} className="h-2 w-3.5 rounded-full bg-accent" />,
            zoneEdges: <ZoneEdges low={low} high={high} currency={currency} />,
          })}
        </span>
        <span className="inline-flex items-center gap-2">
          {rich('{span}Latest price {money}', {
            span: <span aria-hidden={true} className="h-3.5 w-px bg-ink" />,
            money: <Money market={true} amount={price} currency={currency} className="text-ink" />,
          })}
        </span>
      </BarLegend>
    </div>
  )
}
