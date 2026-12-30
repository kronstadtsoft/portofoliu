import type { ExpectedDividend } from '@portfolio/shared'
import { Link } from 'react-router'
import { t } from '../i18n/text'
import { formatDayLong } from '../lib/formats'
import { AccentLink, Money } from './ui'

const LISTED = 10

/** The form for the day the company announces, filled in with the estimate. */
export function announceHref({ day, holdingId }: ExpectedDividend): string {
  return `/calendar/new?date=${day}&dividend=${holdingId}`
}

/** Estimates from the past, apart from the member's own events so that nobody takes them for dates. */
export function ExpectedDividendsSection({
  dividends,
  currency,
}: {
  dividends: readonly ExpectedDividend[]
  currency: string
}) {
  if (dividends.length === 0) {
    return null
  }
  return (
    <section aria-label={t('Expected dividends')} className="space-y-1 pt-2">
      <h2 className="font-display text-xl font-medium tracking-tightest">
        {t('Expected dividends')}
      </h2>
      <p className="max-w-xl text-xs leading-relaxed text-ink-faint">
        {t(
          'Estimated from the ex-dividend days and amounts of the last year, before tax. The real day can be some weeks away, and a company can change or stop its dividend. When it announces the day, open the dividend here and save it as an event.',
        )}
      </p>
      <ul>
        {dividends.slice(0, LISTED).map((one) => (
          <li
            key={`${one.holdingId}-${one.day}`}
            className="flex items-baseline justify-between gap-4 border-b border-hairline py-3 last:border-b-0"
          >
            <div className="min-w-0">
              <Link
                to={announceHref(one)}
                className="text-sm underline-offset-2 [overflow-wrap:anywhere] hover:underline"
              >
                {one.name}
              </Link>
              <p className="tnum mt-1 font-mono text-xs text-ink-faint">
                {t('around {day}', { day: formatDayLong(one.day) ?? one.day })}
              </p>
            </div>
            <Money amount={one.amount} currency={currency} className="shrink-0 text-sm" />
          </li>
        ))}
      </ul>
      <p className="text-sm text-ink-soft">
        <AccentLink to="/transactions">{t('Expected income of the next 12 months')}</AccentLink>
      </p>
    </section>
  )
}
