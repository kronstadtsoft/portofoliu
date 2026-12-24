import type { CurrencyShare } from '@portfolio/shared'
import type { CategorySlice } from '../lib/categories'
import { Money } from './ui'

const GAP = 0.8

/** The arcs only. The legend beside it carries every figure, so the drawing stays hidden. */
export function Donut({ slices, size = 168 }: { slices: readonly CategorySlice[]; size?: number }) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  if (total <= 0) {
    return null
  }
  const radius = 40
  const circumference = 2 * Math.PI * radius
  const gap = slices.length > 1 ? GAP : 0
  let offset = 0
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
      className="shrink-0 forced-color-adjust-none"
    >
      {slices.map((slice) => {
        const dash = (slice.value / total) * circumference
        const drawn = Math.max(dash - gap, Math.min(dash, 0.6))
        const element = (
          <circle
            key={slice.key}
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            stroke={slice.color}
            strokeWidth="11"
            strokeDasharray={`${drawn} ${circumference - drawn}`}
            strokeDashoffset={-offset}
            transform="rotate(-90 50 50)"
          />
        )
        offset += dash
        return element
      })}
    </svg>
  )
}

const SMALLEST_SHARE = 0.1

export function formatShare(value: number, total: number): string {
  if (total <= 0) {
    return '—'
  }
  const pct = (value / total) * 100
  return pct > 0 && pct < SMALLEST_SHARE ? '<0.1%' : `${pct.toFixed(1)}%`
}

export function DonutLegend({
  slices,
  currency,
}: {
  slices: readonly CategorySlice[]
  currency: string
}) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">What you own, by category</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Category</th>
          <th scope="col">Value</th>
          <th scope="col">Share</th>
        </tr>
      </thead>
      <tbody>
        {slices.map((slice) => (
          <tr key={slice.key}>
            <th scope="row" className="py-1 pr-3 text-left font-normal text-ink-soft">
              <span className="inline-flex items-center gap-2.5">
                <span
                  aria-hidden={true}
                  className="size-2.5 shrink-0 rounded-[3px] forced-color-adjust-none"
                  style={{ background: slice.color }}
                />
                {slice.label}
              </span>
            </th>
            <td className="py-1 pr-3 text-right text-xs whitespace-nowrap">
              <Money amount={slice.value} currency={currency} whole={true} personal={true} />
            </td>
            <td className="tnum w-14 py-1 text-right font-mono text-xs text-ink-faint">
              {formatShare(slice.value, total)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** What is owned by currency. One neutral bar, since the chart colours already mean categories. */
export function CurrencySplit({
  shares,
  currency,
}: {
  shares: readonly CurrencyShare[]
  currency: string
}) {
  const total = shares.reduce((sum, share) => sum + share.value, 0)
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">What you own, by the currency it is priced in</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Currency</th>
          <th scope="col">Value</th>
          <th scope="col">Share</th>
        </tr>
      </thead>
      <tbody>
        {shares.map((share) => (
          <tr key={share.currency}>
            <th scope="row" className="w-full py-1 pr-4 text-left font-normal text-ink-soft">
              <span className="flex items-center gap-3">
                <span className="w-9 font-mono text-xs">{share.currency}</span>
                <span
                  aria-hidden={true}
                  className="h-2 min-w-0.5 flex-1 rounded-sm bg-hairline forced-color-adjust-none"
                >
                  <span
                    className="block h-full min-w-0.5 rounded-sm bg-accent"
                    style={{ width: `${(share.value / total) * 100}%` }}
                  />
                </span>
              </span>
            </th>
            <td className="py-1 pr-3 text-right text-xs whitespace-nowrap">
              <Money amount={share.value} currency={currency} whole={true} personal={true} />
            </td>
            <td className="tnum w-14 py-1 text-right font-mono text-xs text-ink-faint">
              {formatShare(share.value, total)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export interface StepPoint {
  readonly key: string
  readonly at: number
  readonly value: number
  readonly title: string
}

export interface LinePoint {
  readonly at: number
  readonly value: number
}

const STEP_PAD = 8

const STEP_WIDTH = 640

const STEP_HEIGHT = 200

interface Scale {
  readonly x: (at: number) => number
  readonly y: (value: number) => number
}

function scaleFor(ats: readonly number[], values: readonly number[]): Scale {
  const minAt = Math.min(...ats)
  const spanAt = Math.max(...ats) - minAt || 1
  const minValue = Math.min(...values)
  const spanValue = Math.max(...values) - minValue || 1
  const inner = STEP_HEIGHT - STEP_PAD * 2
  return {
    x: (at) => ((at - minAt) / spanAt) * STEP_WIDTH,
    y: (value) => STEP_HEIGHT - STEP_PAD - ((value - minValue) / spanValue) * inner,
  }
}

function linePath(points: readonly LinePoint[], scale: Scale): string {
  return points
    .map(
      (point, index) =>
        `${index === 0 ? 'M' : 'L'}${scale.x(point.at).toFixed(1)} ${scale.y(point.value).toFixed(1)}`,
    )
    .join(' ')
}

function stepPath(points: readonly StepPoint[], scale: Scale): string {
  const [first, ...rest] = points
  if (first === undefined) {
    return ''
  }
  const parts = [`M${scale.x(first.at).toFixed(1)} ${scale.y(first.value).toFixed(1)}`]
  for (const point of rest) {
    parts.push(`H${scale.x(point.at).toFixed(1)}`, `V${scale.y(point.value).toFixed(1)}`)
  }
  parts.push(`H${STEP_WIDTH.toFixed(1)}`)
  return parts.join(' ')
}

export function StepLine({
  prices,
  steps,
  label,
}: {
  prices: readonly LinePoint[]
  steps: readonly StepPoint[]
  label: string
}) {
  if (prices.length < 2 || steps.length < 2) {
    return null
  }
  const scale = scaleFor(
    [...prices.map((point) => point.at), ...steps.map((point) => point.at)],
    [...prices.map((point) => point.value), ...steps.map((point) => point.value)],
  )
  return (
    <svg
      viewBox={`0 0 ${STEP_WIDTH} ${STEP_HEIGHT}`}
      preserveAspectRatio="none"
      className="h-52 w-full"
      role="img"
      aria-label={label}
    >
      <path
        d={linePath(prices, scale)}
        fill="none"
        stroke="var(--color-ink-faint)"
        strokeWidth="1.25"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={stepPath(steps, scale)}
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="1.75"
        strokeLinejoin="miter"
        vectorEffect="non-scaling-stroke"
      />
      {steps.map((point) => (
        <circle
          key={point.key}
          cx={scale.x(point.at).toFixed(1)}
          cy={scale.y(point.value).toFixed(1)}
          r="7"
          fill="var(--color-accent)"
          fillOpacity="0.18"
          stroke="var(--color-accent)"
          strokeWidth="1.25"
          vectorEffect="non-scaling-stroke"
        >
          <title>{point.title}</title>
        </circle>
      ))}
    </svg>
  )
}

const TREND_WIDTH = 280

const TREND_HEIGHT = 64

const TREND_PAD = 3

const DAY_MS = 86_400_000

export interface TrendPoint {
  readonly date: string
  readonly value: number
}

/**
 * A line of daily totals placed by date, so a missing day reads as a straight stretch rather
 * than vanishing. The label states the figures the line shows.
 */
export function TrendLine({
  points,
  label,
  className = 'h-16 w-full',
}: {
  points: readonly TrendPoint[]
  label: string
  className?: string
}) {
  if (points.length < 2) {
    return null
  }
  const times = points.map((point) => Date.parse(point.date))
  const first = times[0] ?? 0
  const span = Math.max((times.at(-1) ?? first) - first, DAY_MS)
  const values = points.map((point) => point.value)
  const min = Math.min(...values)
  const rise = Math.max(...values) - min || 1
  const path = points
    .map((point, index) => {
      const x = (((times[index] ?? first) - first) / span) * TREND_WIDTH
      const y =
        TREND_HEIGHT - TREND_PAD - ((point.value - min) / rise) * (TREND_HEIGHT - TREND_PAD * 2)
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')
  const rising = (values.at(-1) ?? 0) >= (values[0] ?? 0)
  return (
    <svg
      viewBox={`0 0 ${TREND_WIDTH} ${TREND_HEIGHT}`}
      preserveAspectRatio="none"
      className={className}
      role="img"
      aria-label={label}
    >
      <path
        d={path}
        fill="none"
        stroke={rising ? 'var(--color-up)' : 'var(--color-down)'}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
