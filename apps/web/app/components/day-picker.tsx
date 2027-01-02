import { type PointerEvent, useState } from 'react'
import { t } from '../i18n/text'

/** Goes round a chart that has a `DaySlider`, which is there without being seen. */
export const DAY_CHART =
  'relative rounded-sm outline-offset-4 outline-accent has-[:focus-visible]:outline-2'

interface DayPicker {
  /** The place of the day in the list, or null while none is picked. */
  readonly chosen: number | null
  readonly pickByKey: (at: number | null) => void
  /** For the drawing itself, which has to span the first day to the last exactly. */
  readonly pointer: {
    readonly onPointerMove: (event: PointerEvent<SVGSVGElement>) => void
    readonly onPointerDown: (event: PointerEvent<SVGSVGElement>) => void
    readonly onPointerCancel: () => void
    readonly onPointerLeave: (event: PointerEvent<SVGSVGElement>) => void
  }
}

/**
 * Which day of a chart is pointed at, touched, or reached with the keys. `times` runs upwards. Give
 * the chart a `key` of what it shows, so a day picked in one period is not carried into another.
 */
export function useDayPicker(times: readonly number[]): DayPicker {
  const [pointed, setPointed] = useState<number | null>(null)
  const [keyed, setKeyed] = useState<number | null>(null)
  const first = times[0] ?? 0
  const span = (times.at(-1) ?? first) - first || 1
  const follow = (event: PointerEvent<SVGSVGElement>): void => {
    const box = event.currentTarget.getBoundingClientRect()
    const time = first + ((event.clientX - box.left) / box.width) * span
    const next = times.findIndex((day) => day >= time)
    const after = next === -1 ? times.length - 1 : next
    const before = Math.max(0, after - 1)
    setPointed(time - (times[before] ?? first) < (times[after] ?? first) - time ? before : after)
  }
  const picked = pointed ?? keyed
  return {
    // New figures can be fewer than those the day was picked in.
    chosen: picked === null || picked >= times.length ? null : picked,
    pickByKey: (at) => {
      setPointed(null)
      setKeyed(at)
    },
    pointer: {
      onPointerMove: follow,
      onPointerDown: follow,
      // The finger turned out to scroll the page.
      onPointerCancel: () => setPointed(null),
      // A finger covers what it points at, so its day stays once the finger is gone.
      onPointerLeave: (event) => {
        if (event.pointerType === 'mouse') {
          setPointed(null)
        }
      },
    },
  }
}

/** The days one by one for a keyboard, and for a screen reader in words. */
export function DaySlider({
  picker,
  days,
  spoken,
}: {
  picker: DayPicker
  days: number
  spoken: string
}) {
  return (
    <input
      type="range"
      className="sr-only"
      min={0}
      max={days - 1}
      value={picker.chosen ?? days - 1}
      aria-label={t('Day on the chart')}
      aria-valuetext={spoken}
      onChange={(event) => picker.pickByKey(event.currentTarget.valueAsNumber)}
      onBlur={() => picker.pickByKey(null)}
    />
  )
}

/** The upright line through the picked day. */
export function DayLine({ x, height }: { x: number; height: number }) {
  return (
    <line
      x1={x}
      x2={x}
      y1="0"
      y2={height}
      stroke="var(--color-ink-faint)"
      strokeWidth="1"
      vectorEffect="non-scaling-stroke"
    />
  )
}
