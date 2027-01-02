import { type CurrencyShare, priceDigits } from '@portfolio/shared'
import type { ReactNode } from 'react'
import { t } from '../i18n/text'
import type { CategorySlice } from '../lib/categories'
import { formatDay, formatNumber } from '../lib/formats'
import { useAmounts } from './amounts'
import { barPct } from './bars'
import { DAY_CHART, DayLine, DaySlider, useDayPicker } from './day-picker'
import { Money } from './ui'

const GAP = 0.8

const totalOf = (parts: readonly { readonly value: number }[]): number =>
  parts.reduce((sum, part) => sum + part.value, 0)

/** The arcs only. The legend beside it carries every figure, so the drawing stays hidden. */
export function Donut({ slices, size = 168 }: { slices: readonly CategorySlice[]; size?: number }) {
  const total = totalOf(slices)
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
  return pct > 0 && pct < SMALLEST_SHARE
    ? `<${formatNumber(SMALLEST_SHARE, 1)}%`
    : `${formatNumber(pct, 1)}%`
}

interface ShareRow {
  readonly key: string
  readonly label: ReactNode
  readonly value: number
}

/** What is owned, one part a row: its name, its sum and its share of the whole. */
function ShareTable({
  caption,
  heading,
  rows,
  currency,
}: {
  caption: string
  heading: string
  rows: readonly ShareRow[]
  currency: string
}) {
  const total = totalOf(rows)
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">{heading}</th>
          <th scope="col">{t('Value')}</th>
          <th scope="col">{t('Share')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <th scope="row" className="w-full py-1 pr-3 text-left font-normal text-ink-soft">
              {row.label}
            </th>
            <td className="py-1 pr-3 text-right text-xs whitespace-nowrap">
              <Money amount={row.value} currency={currency} whole={true} />
            </td>
            <td className="tnum w-14 py-1 text-right font-mono text-xs text-ink-faint">
              {formatShare(row.value, total)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function DonutLegend({
  slices,
  currency,
}: {
  slices: readonly CategorySlice[]
  currency: string
}) {
  return (
    <ShareTable
      caption={t('What you own, by category')}
      heading={t('Category')}
      currency={currency}
      rows={slices.map(({ key, label, color, value }) => ({
        key,
        value,
        label: (
          <span className="inline-flex items-center gap-2.5">
            <span
              aria-hidden={true}
              className="size-2.5 shrink-0 rounded-[3px] forced-color-adjust-none"
              style={{ background: color }}
            />
            {label}
          </span>
        ),
      }))}
    />
  )
}

export interface BarRow {
  readonly key: string
  readonly name: string
  readonly value: number
  /** A line under the name. */
  readonly note?: ReactNode
  /** For the part that stands for what is not known. */
  readonly faint?: boolean
}

/** Shares with one neutral bar each, since the chart colours already mean categories. */
export function ShareBars({
  caption,
  heading,
  rows,
  currency,
  codes = false,
}: {
  caption: string
  heading: string
  rows: readonly BarRow[]
  currency: string
  /** Names that are short codes of one length, set beside the bar instead of above it. */
  codes?: boolean
}) {
  const total = totalOf(rows)
  return (
    <ShareTable
      caption={caption}
      heading={heading}
      currency={currency}
      rows={rows.map(({ key, name, value, note, faint = false }) => ({
        key,
        value,
        label: (
          <span className={codes ? 'flex w-full items-center gap-3' : 'block space-y-1'}>
            <span className={codes ? 'w-9 font-mono text-xs' : 'block [overflow-wrap:anywhere]'}>
              {name}
              {note === undefined ? null : (
                <span className="block text-xs text-ink-faint">{note}</span>
              )}
            </span>
            <span
              aria-hidden={true}
              className="block h-2 flex-1 rounded-sm bg-hairline forced-color-adjust-none"
            >
              <span
                className={`block h-full min-w-0.5 rounded-sm ${faint ? 'bg-ink-faint' : 'bg-accent'}`}
                style={{ width: barPct(value, total) }}
              />
            </span>
          </span>
        ),
      }))}
    />
  )
}

export function CurrencySplit({
  shares,
  currency,
  caption = t('What you own, by the currency it is priced in'),
}: {
  shares: readonly CurrencyShare[]
  currency: string
  caption?: string
}) {
  return (
    <ShareBars
      caption={caption}
      heading={t('Currency')}
      currency={currency}
      codes={true}
      rows={shares.map((share) => ({
        key: share.currency,
        name: share.currency,
        value: share.value,
      }))}
    />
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

/** The last one at a time or before it, in a list that runs upwards. */
const standing = <Point extends LinePoint>(points: readonly Point[], at: number): Point | null =>
  points.filter((point) => point.at <= at).at(-1) ?? null

export function StepLine({
  prices,
  steps,
  label,
  currency,
}: {
  prices: readonly LinePoint[]
  steps: readonly StepPoint[]
  label: string
  currency: string
}) {
  const sorted = [...prices, ...steps].map((point) => point.at).sort((left, right) => left - right)
  // One stop a day, at its last moment: a price is dated at midnight, a revision when it was saved.
  const times = [...new Map(sorted.map((time) => [Math.floor(time / DAY_MS), time])).values()]
  const picker = useDayPicker(times)
  const at = times[picker.chosen ?? times.length - 1]
  if (at === undefined || prices.length < 2 || steps.length < 2) {
    return null
  }
  const scale = scaleFor(sorted, [
    ...prices.map((point) => point.value),
    ...steps.map((point) => point.value),
  ])
  const day = formatDay(new Date(at).toISOString())
  const figures = [
    { name: t('Valuation'), ink: 'text-accent', point: standing(steps, at) },
    { name: t('Price'), ink: 'text-ink-faint', point: standing(prices, at) },
  ].flatMap(({ name, ink, point }) =>
    point === null
      ? []
      : [
          {
            name,
            ink,
            value: point.value,
            words:
              `${name} ${formatNumber(point.value, priceDigits(point.value))} ${currency}`.trim(),
          },
        ],
  )
  return (
    <figure className="space-y-2">
      <figcaption className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-xs text-ink-soft">
        <span className="tnum min-w-24">{day}</span>
        {figures.map(({ name, ink, value }) => (
          <span key={name} className="inline-flex items-baseline gap-2">
            <span aria-hidden={true} className={`${ink} forced-color-adjust-none`}>
              —
            </span>
            {name} <Money market={true} amount={value} currency={currency} />
          </span>
        ))}
      </figcaption>
      <div className={DAY_CHART}>
        <DaySlider
          picker={picker}
          days={times.length}
          spoken={[day, ...figures.map(({ words }) => words)].join(', ')}
        />
        <svg
          viewBox={`0 0 ${STEP_WIDTH} ${STEP_HEIGHT}`}
          preserveAspectRatio="none"
          className="block h-52 w-full touch-pan-y"
          role="img"
          aria-label={label}
          {...picker.pointer}
        >
          {picker.chosen === null ? null : <DayLine x={scale.x(at)} height={STEP_HEIGHT} />}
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
      </div>
    </figure>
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
  currency,
  className = 'h-16 w-full',
}: {
  points: readonly TrendPoint[]
  label: string
  currency: string
  className?: string
}) {
  const times = points.map((point) => Date.parse(point.date))
  const picker = useDayPicker(times)
  const { hidden } = useAmounts()
  const at = picker.chosen ?? points.length - 1
  const shown = points[at]
  if (points.length < 2 || shown === undefined) {
    return null
  }
  const first = times[0] ?? 0
  const span = Math.max((times.at(-1) ?? first) - first, DAY_MS)
  const values = points.map((point) => point.value)
  const min = Math.min(...values)
  const rise = Math.max(...values) - min || 1
  const xOf = (index: number): number => (((times[index] ?? first) - first) / span) * TREND_WIDTH
  const path = points
    .map((point, index) => {
      const x = xOf(index)
      const y =
        TREND_HEIGHT - TREND_PAD - ((point.value - min) / rise) * (TREND_HEIGHT - TREND_PAD * 2)
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')
  const rising = (values.at(-1) ?? 0) >= (values[0] ?? 0)
  const day = formatDay(shown.date)
  return (
    <figure className="space-y-2">
      <figcaption className="flex flex-wrap items-baseline gap-x-4 text-xs text-ink-soft">
        <span className="tnum min-w-24">{day}</span>
        <Money amount={shown.value} currency={currency} whole={true} />
      </figcaption>
      <div className={DAY_CHART}>
        <DaySlider
          picker={picker}
          days={points.length}
          spoken={`${day}, ${hidden ? t('amount hidden') : `${formatNumber(shown.value, 0)} ${currency}`}`}
        />
        <svg
          viewBox={`0 0 ${TREND_WIDTH} ${TREND_HEIGHT}`}
          preserveAspectRatio="none"
          className={`block touch-pan-y ${className}`}
          role="img"
          aria-label={label}
          {...picker.pointer}
        >
          {picker.chosen === null ? null : <DayLine x={xOf(at)} height={TREND_HEIGHT} />}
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
      </div>
    </figure>
  )
}
