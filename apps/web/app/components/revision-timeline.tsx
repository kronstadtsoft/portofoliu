import { priceDigits } from '@portfolio/shared'
import { phrase, said, t } from '../i18n/text'
import { formatDay, formatNumber } from '../lib/formats'
import type { PricePoint, RevisionPoint, RevisionTimelineData } from '../lib/research-revisions'
import { type LinePoint, StepLine, type StepPoint } from './charts'
import { SectionTitle } from './research-ui'
import { Card, Money } from './ui'

export const NO_REASON = phrase('No reason given')

export const OTHER_CURRENCY = phrase(
  'The values from before the change of currency are not shown: they are not on the same scale.',
)

const NOT_MOVED = phrase('The valuation has not moved yet. Revisions appear here once it does.')

export const TRUNCATED = phrase(
  'This note has more saved versions than the timeline reads, so anything older than what is drawn here is missing.',
)

function titleFor(line: RevisionPoint, currency: string): string {
  const day = formatDay(line.date) ?? line.date
  const amount = `${formatNumber(line.value, priceDigits(line.value))}${currency === '' ? '' : ` ${currency}`}`
  return `${day} — ${amount} (${line.reason ?? said(NO_REASON)})`
}

function stepsOf(revisions: readonly RevisionPoint[], currency: string): readonly StepPoint[] {
  return revisions.flatMap((line) => {
    const at = Date.parse(line.date)
    return Number.isNaN(at)
      ? []
      : [{ key: line.date, at, value: line.value, title: titleFor(line, currency) }]
  })
}

function pricesOf(prices: readonly PricePoint[]): readonly LinePoint[] {
  return prices.flatMap((point) => {
    const at = Date.parse(`${point.date}T00:00:00Z`)
    return Number.isNaN(at) ? [] : [{ at, value: point.price }]
  })
}

function AnchoringNotice({ streak }: { streak: number }) {
  return (
    <p className="mb-4 max-w-prose border-l-2 border-hairline pl-3 text-xs leading-relaxed text-ink-soft">
      {t(
        'The valuation has been tracking the price for its last {streak} revisions — review the reasons.',
        { streak },
      )}
    </p>
  )
}

function TruncatedNotice() {
  return (
    <p className="mt-3 max-w-prose text-xs leading-relaxed text-ink-faint">{said(TRUNCATED)}</p>
  )
}

function RevisionRow({ line, currency }: { line: RevisionPoint; currency: string }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-hairline py-2.5 last:border-b-0">
      <span className="tnum min-w-32 font-mono text-xs text-ink-faint">
        {formatDay(line.date) ?? line.date}
      </span>
      <span className="text-sm">
        <Money market={true} amount={line.value} currency={currency} />
      </span>
      {line.basis === 'ev' ? (
        <span className="text-[11px] uppercase tracking-[0.14em] text-ink-faint">{t('EV')}</span>
      ) : null}
      <span
        className={`w-full text-xs leading-relaxed ${
          line.reason === null ? 'text-ink-faint italic' : 'text-ink-soft'
        }`}
      >
        {line.reason ?? said(NO_REASON)}
      </span>
    </li>
  )
}

export function RevisionTimeline({ timeline }: { timeline: RevisionTimelineData }) {
  const { revisions, currency, flagged, streak, truncated } = timeline
  if (revisions.length < 2) {
    return (
      <div>
        <p className="max-w-prose text-sm leading-relaxed text-ink-soft">
          {said(timeline.otherCurrency ? OTHER_CURRENCY : NOT_MOVED)}
        </p>
        {truncated ? <TruncatedNotice /> : null}
      </div>
    )
  }
  const steps = stepsOf(revisions, currency)
  const prices = pricesOf(timeline.prices)
  const newestFirst = [...revisions].reverse()
  return (
    <Card className="px-5 py-4">
      {flagged ? <AnchoringNotice streak={streak} /> : null}
      <StepLine
        prices={prices}
        steps={steps}
        label={t('Valuation revisions against the price series')}
        currency={currency}
      />
      <ul className="mt-2">
        {newestFirst.map((line) => (
          <RevisionRow key={line.date} line={line} currency={currency} />
        ))}
      </ul>
      {timeline.otherCurrency ? (
        <p className="mt-3 text-xs leading-relaxed text-ink-faint">{said(OTHER_CURRENCY)}</p>
      ) : null}
      {truncated ? <TruncatedNotice /> : null}
    </Card>
  )
}

export function ValuationTimelineSection({ timeline }: { timeline: RevisionTimelineData }) {
  const { length } = timeline.revisions
  const aside = timeline.truncated
    ? t('{length} recent revisions', { length })
    : t('{length} revisions', { length })
  return (
    <section>
      <SectionTitle aside={length < 2 ? undefined : aside}>{t('Valuation timeline')}</SectionTitle>
      <RevisionTimeline timeline={timeline} />
    </section>
  )
}
