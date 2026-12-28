import type { UnrecordedDividend } from '@portfolio/shared'
import { Form } from 'react-router'
import { rich, t } from '../i18n/text'
import { formatDay, formatQuantity } from '../lib/formats'
import { Quantity } from './holdings-ledger'
import { Button, ButtonLink, Card, KICKER, Money } from './ui'

export const dividendHref = ({ holdingId, day }: UnrecordedDividend): string =>
  `/transactions/new?holding=${holdingId}&dividend=${day}`

/** What is known about a dividend, in one line. */
export function DividendFacts({ dividend }: { dividend: UnrecordedDividend }) {
  const { day, units, perUnit, amount, currency } = dividend
  return (
    <>
      {amount === null || perUnit === null || units === null
        ? t('Ex-dividend {day}. The amount is not known.', { day: formatDay(day) })
        : rich(
            'Ex-dividend {day}, when you held {quantity} at {each} {currency} each: about {money} before tax.',
            {
              day: formatDay(day),
              quantity: <Quantity quantity={units} />,
              each: formatQuantity(perUnit),
              currency,
              money: <Money amount={amount} currency={currency} />,
            },
          )}
    </>
  )
}

export function UnrecordedDividends({
  dividends,
  onHolding = false,
}: {
  dividends: readonly UnrecordedDividend[]
  /** On the page of the holding, where a skip leads back. */
  onHolding?: boolean
}) {
  if (dividends.length === 0) {
    return null
  }
  return (
    <section aria-label={t('Dividends to record')} className="space-y-3">
      <h2 className={KICKER}>{t('Dividends to record')}</h2>
      <Card className="px-5">
        <ul>
          {dividends.map((dividend) => (
            <li
              key={dividend.holdingId}
              className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-hairline py-4 last:border-b-0"
            >
              <div className="min-w-0 flex-1 basis-64 [overflow-wrap:anywhere]">
                <p className="text-sm">{dividend.name}</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-faint">
                  <DividendFacts dividend={dividend} />
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Form method="post" action="/transactions">
                  <input type="hidden" name="holding" value={dividend.holdingId} />
                  {onHolding ? <input type="hidden" name="from" value="holding" /> : null}
                  <input type="hidden" name="day" value={dividend.day} />
                  <Button
                    type="submit"
                    variant="quiet"
                    aria-label={t('Skip the dividend of {name}', { name: dividend.name })}
                  >
                    {t('Skip')}
                  </Button>
                </Form>
                <ButtonLink
                  to={dividendHref(dividend)}
                  label={t('Record the dividend of {name}', { name: dividend.name })}
                >
                  {t('Record')}
                </ButtonLink>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  )
}
