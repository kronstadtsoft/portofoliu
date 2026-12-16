export interface DonutSlice {
  readonly label: string
  readonly value: number
}

const SLICE_COLORS = [
  'var(--color-cat-1)',
  'var(--color-cat-2)',
  'var(--color-cat-3)',
  'var(--color-cat-4)',
  'var(--color-cat-5)',
  'var(--color-cat-6)',
]

export function Donut({ slices, size = 168 }: { slices: readonly DonutSlice[]; size?: number }) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  if (total <= 0) {
    return null
  }
  const radius = 40
  const circumference = 2 * Math.PI * radius
  let offset = 0
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      {slices.map((slice, index) => {
        const fraction = slice.value / total
        const dash = fraction * circumference
        const element = (
          <circle
            key={slice.label}
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            stroke={SLICE_COLORS[index % SLICE_COLORS.length]}
            strokeWidth="11"
            strokeDasharray={`${dash} ${circumference - dash}`}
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

export function DonutLegend({ slices }: { slices: readonly DonutSlice[] }) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  return (
    <ul className="space-y-2">
      {slices.map((slice, index) => (
        <li key={slice.label} className="flex items-center gap-2.5 text-sm">
          <span
            aria-hidden={true}
            className="size-2.5 rounded-[3px]"
            style={{ background: SLICE_COLORS[index % SLICE_COLORS.length] }}
          />
          <span className="text-ink-soft">{slice.label}</span>
          <span className="tnum ml-auto font-mono text-xs text-ink-faint">
            {total > 0 ? ((slice.value / total) * 100).toFixed(1) : '0.0'}%
          </span>
        </li>
      ))}
    </ul>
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

const SPARK_PAD = 3

export function Sparkline({
  points,
  width = 280,
  height = 64,
  className = 'h-16 w-full',
}: {
  points: readonly number[]
  width?: number
  height?: number
  className?: string
}) {
  if (points.length < 2) {
    return null
  }
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const step = width / (points.length - 1)
  const path = points
    .map((value, index) => {
      const x = index * step
      const y = height - SPARK_PAD - ((value - min) / span) * (height - SPARK_PAD * 2)
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')
  const rising = (points.at(-1) ?? 0) >= (points[0] ?? 0)
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={className}
      role="img"
      aria-label="Trend"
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
