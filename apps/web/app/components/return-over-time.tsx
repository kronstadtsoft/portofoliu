import {
  type AccountScope,
  type PeriodRate,
  RETURN_PERIODS,
  type ShownOverTime,
  type TrendDay,
} from '@portfolio/shared'
import { type PointerEvent, useState } from 'react'
import { Link } from 'react-router'
import { counted, phrase, rich, said, t } from '../i18n/text'
import { returnPath } from '../lib/account-scope'
import { formatDay, formatSignedPct } from '../lib/formats'
import { HEAD_ROW } from './table'
import { ChoiceLinks, QUIET_LINK, toneFor } from './ui'

const OWN = phrase('Your investments')

const WIDTH = 640

const HEIGHT = 220

const PAD = 10

const PERCENT = 100

const labelOf = (key: string | null): string =>
  said(RETURN_PERIODS.find((period) => period.key === key)?.label ?? '')

function Mark({ dashed }: { dashed: boolean }) {
  return (
    <svg width="18" height="8" aria-hidden="true" className="shrink-0 forced-color-adjust-none">
      <line
        x1="0"
        x2="18"
        y1="4"
        y2="4"
        stroke={dashed ? 'var(--color-ink-faint)' : 'var(--color-accent)'}
        strokeWidth="2"
        strokeDasharray={dashed ? '4 3' : undefined}
      />
    </svg>
  )
}

/** The name and figure of each line, for the last day or the one that is pointed at. */
function Legend({ at, index }: { at: TrendDay; index: string | null }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-xs text-ink-soft">
      <span className="tnum min-w-24">{formatDay(at.day)}</span>
      <span className="inline-flex items-center gap-2">
        <Mark dashed={false} />
        {said(OWN)} <span className="tnum font-mono text-ink">{formatSignedPct(at.own)}</span>
      </span>
      {index === null || at.index === null ? null : (
        <span className="inline-flex items-center gap-2">
          <Mark dashed={true} />
          {index} <span className="tnum font-mono text-ink">{formatSignedPct(at.index)}</span>
        </span>
      )}
    </div>
  )
}

const spoken = (point: TrendDay, index: string | null): string =>
  [
    formatDay(point.day),
    `${said(OWN)} ${formatSignedPct(point.own)}`,
    ...(index === null || point.index === null ? [] : [`${index} ${formatSignedPct(point.index)}`]),
  ].join(', ')

/** Two lines in percent from one start. The table below it has the same figures in words. */
function TrendChart({
  trend,
  index,
  label,
}: {
  trend: readonly TrendDay[]
  index: string | null
  label: string
}) {
  const [pointed, setPointed] = useState<number | null>(null)
  const [keyed, setKeyed] = useState<number | null>(null)
  const last = trend.at(-1)
  if (trend.length < 2 || last === undefined) {
    return null
  }
  const times = trend.map(({ day }) => Date.parse(day))
  const [first = 0] = times
  const span = (times.at(-1) ?? first) - first || 1
  const values = trend.flatMap((point) =>
    point.index === null ? [point.own] : [point.own, point.index],
  )
  const low = Math.min(0, ...values)
  const high = Math.max(0, ...values)
  const rise = high - low || 1
  const x = (at: number): number => (((times[at] ?? first) - first) / span) * WIDTH
  const y = (value: number): number => HEIGHT - PAD - ((value - low) / rise) * (HEIGHT - PAD * 2)
  const line = (valueAt: (point: TrendDay) => number | null): string => {
    let drawing = false
    return trend
      .map((point, at) => {
        const value = valueAt(point)
        const step =
          value === null ? '' : `${drawing ? 'L' : 'M'}${x(at).toFixed(1)} ${y(value).toFixed(1)}`
        drawing = value !== null
        return step
      })
      .join(' ')
  }
  const follow = (event: PointerEvent<SVGSVGElement>): void => {
    const box = event.currentTarget.getBoundingClientRect()
    const time = first + ((event.clientX - box.left) / box.width) * span
    const next = times.findIndex((day) => day >= time)
    const after = next === -1 ? times.length - 1 : next
    const before = Math.max(0, after - 1)
    setPointed(time - (times[before] ?? first) < (times[after] ?? first) - time ? before : after)
  }
  // Another period can be shorter than the one the pointer was on.
  const picked = pointed ?? keyed
  const chosen = picked === null || picked >= trend.length ? null : picked
  const marks = [...new Set([high, 0, low])]
  return (
    <figure className="space-y-2">
      <figcaption>
        <Legend at={chosen === null ? last : (trend[chosen] ?? last)} index={index} />
      </figcaption>
      <div className="relative h-56 rounded-sm outline-offset-4 outline-accent has-[:focus-visible]:outline-2">
        {/* The days one by one for a keyboard, and for a screen reader in words. */}
        <input
          type="range"
          className="sr-only"
          min={0}
          max={trend.length - 1}
          value={chosen ?? trend.length - 1}
          aria-label={t('Day on the chart')}
          aria-valuetext={spoken(trend[chosen ?? trend.length - 1] ?? last, index)}
          onChange={(event) => {
            setPointed(null)
            setKeyed(event.currentTarget.valueAsNumber)
          }}
          onBlur={() => setKeyed(null)}
        />
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="absolute inset-y-0 left-0 h-full w-[calc(100%-3.5rem)] touch-pan-y forced-color-adjust-none"
          role="img"
          aria-label={label}
          onPointerMove={follow}
          onPointerDown={follow}
          onPointerLeave={() => setPointed(null)}
        >
          {marks.map((value) => (
            <line
              key={value}
              x1="0"
              x2={WIDTH}
              y1={y(value)}
              y2={y(value)}
              stroke="var(--color-hairline)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {chosen === null ? null : (
            <line
              x1={x(chosen)}
              x2={x(chosen)}
              y1="0"
              y2={HEIGHT}
              stroke="var(--color-ink-faint)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <path
            d={line((day) => day.index)}
            fill="none"
            stroke="var(--color-ink-faint)"
            strokeWidth="1.75"
            strokeDasharray="4 3"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={line((day) => day.own)}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="2"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {marks
          // The line at zero is drawn, and its figure left out where it would touch another.
          .filter(
            (value) =>
              value !== 0 || Math.min(high, -low) === 0 || Math.min(high, -low) / rise > 0.12,
          )
          .map((value) => (
            <span
              key={value}
              aria-hidden={true}
              className="tnum absolute right-0 w-13 -translate-y-1/2 text-right font-mono text-[11px] text-ink-faint"
              style={{ top: `${(y(value) / HEIGHT) * PERCENT}%` }}
            >
              {value === 0 ? '0%' : formatSignedPct(value)}
            </span>
          ))}
      </div>
      <div className="tnum flex w-[calc(100%-3.5rem)] justify-between text-[11px] text-ink-faint">
        <span>{formatDay(trend[0]?.day ?? null)}</span>
        <span>{formatDay(last.day)}</span>
      </div>
    </figure>
  )
}

function RateCell({ rate }: { rate: PeriodRate | undefined }) {
  return (
    <td className="figure py-2 pl-3 text-right align-top">
      {rate === undefined ? (
        '—'
      ) : (
        <>
          <span className={toneFor(rate.total)}>{formatSignedPct(rate.total)}</span>
          {rate.perYear === null ? null : (
            <span className="block text-xs whitespace-nowrap text-ink-faint">
              {t('{signedPct} a year', { signedPct: formatSignedPct(rate.perYear) })}
            </span>
          )}
        </>
      )}
    </td>
  )
}

function PeriodTable({ shown, index }: { shown: ShownOverTime; index: string | null }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{t('Return over each period')}</caption>
      <thead>
        <tr className={HEAD_ROW}>
          <th scope="col" className="py-2 font-medium">
            {t('Period')}
          </th>
          <th scope="col" className="py-2 pl-3 text-right font-medium">
            {said(OWN)}
          </th>
          {index === null ? null : (
            <th scope="col" className="py-2 pl-3 text-right font-medium">
              {index}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {shown.periods.map((period) => (
          <tr key={period.key} className="border-hairline border-b">
            <th scope="row" className="py-2 text-left align-top font-normal">
              {labelOf(period.key)}
              <span className="block text-xs text-ink-faint">
                {shown.until === null
                  ? t('since {day}', { day: formatDay(period.since) })
                  : t('{day} to {day2}', {
                      day: formatDay(period.since),
                      day2: formatDay(shown.until),
                    })}
              </span>
            </th>
            <RateCell rate={period} />
            {index === null ? null : (
              <RateCell rate={period.indexes.find(({ series }) => series === shown.index)} />
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function WithoutPrices({ rows }: { rows: ShownOverTime['withoutPrices'] }) {
  if (rows.length === 0) {
    return null
  }
  return (
    <details className="text-xs text-ink-soft">
      <summary className="cursor-pointer">
        {t('{count} not in these figures', {
          count: counted(rows.length, 'holding is', 'holdings are'),
        })}
      </summary>
      <p className="mt-2">
        {t(
          'They have no daily prices that match their trades. Those of a new holding arrive overnight. One you price by hand has none, and neither has gold by the ounce or a Romanian government bond.',
        )}
      </p>
      <ul className="mt-2 space-y-1">
        {rows.map(({ holdingId, name }) => (
          <li key={holdingId} className="[overflow-wrap:anywhere]">
            <Link to={`/holdings/${holdingId}/transactions`} className={QUIET_LINK}>
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** How the investments did from day to day, whatever was paid in or taken out on the way. */
export function OverTime({
  shown,
  yearlyAbove,
  account,
}: {
  shown: ShownOverTime | null
  /** The figure above this part is a money-weighted one. */
  yearlyAbove: boolean
  /** The one account that the page is about, or null for all of them. */
  account: AccountScope | null
}) {
  if (shown === null) {
    return (
      <p className="text-ink-soft text-xs">
        {t(
          'The return over time cannot be shown right now, because the daily prices did not load.',
        )}
      </p>
    )
  }
  const index = shown.indexes.find(({ series }) => series === shown.index)?.name ?? null
  const period = shown.periods.find(({ key }) => key === shown.period)
  return (
    <section aria-label={t('Over time')} className="space-y-4">
      <h2 className="font-display text-xl font-medium tracking-tightest">{t('Over time')}</h2>
      {period === undefined ? (
        <p className="text-sm text-ink-soft">
          {t(
            'No holding has daily prices to follow yet. For a holding with a price symbol they arrive overnight, and then this part shows how your investments did over a month, a year and longer.',
          )}
        </p>
      ) : (
        <>
          <ChoiceLinks
            label={t('Period')}
            chosen={period.key}
            choices={shown.periods.map(({ key }) => ({
              key,
              name: labelOf(key),
              to: returnPath({ account, period: key, index: shown.index }),
            }))}
          />
          {shown.indexes.length < 2 ? null : (
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-faint">
              {rich('Compare with {choiceLinks}', {
                choiceLinks: (
                  <ChoiceLinks
                    label={t('Index')}
                    chosen={shown.index ?? ''}
                    choices={shown.indexes.map(({ series, name }) => ({
                      key: series,
                      name,
                      to: returnPath({ account, period: period.key, index: series }),
                    }))}
                  />
                ),
              })}
            </div>
          )}
          <TrendChart
            trend={shown.trend}
            index={index}
            label={t('{labelOf}: {OWN} {signedPct}. The table below has every period.', {
              labelOf: labelOf(period.key),
              OWN: said(OWN),
              signedPct: formatSignedPct(period.total),
            })}
          />
          <PeriodTable shown={shown} index={index} />
          <p className="text-ink-soft text-xs">
            {[
              t(
                'Time-weighted, from the daily closing prices of {count}: money you added or took out does not change it, so you can compare it with a fund or an index.',
                { count: counted(shown.holdings, 'holding', 'holdings') },
              ),
              ...(yearlyAbove
                ? [t('The return per year above does count when your money went in.')]
                : []),
              t(
                'Dividends count on the day you recorded them, or on the last day you held the holding if they came after you sold all of it.',
              ),
            ].join(' ')}
          </p>
        </>
      )}
      <WithoutPrices rows={shown.withoutPrices} />
    </section>
  )
}
