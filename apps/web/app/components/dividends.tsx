import type { UnrecordedDividend } from '@portfolio/shared'
import { Form } from 'react-router'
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
      Ex-dividend {formatDay(day)}
      {perUnit === null || units === null || amount === null ? (
        '. The amount is not known.'
      ) : (
        <>
          , when you held <Quantity quantity={units} /> at {formatQuantity(perUnit)} {currency}{' '}
          each: about <Money amount={amount} currency={currency} /> before tax.
        </>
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
    <section aria-label="Dividends to record" className="space-y-3">
      <h2 className={KICKER}>Dividends to record</h2>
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
                    aria-label={`Skip the dividend of ${dividend.name}`}
                  >
                    Skip
                  </Button>
                </Form>
                <ButtonLink
                  to={dividendHref(dividend)}
                  label={`Record the dividend of ${dividend.name}`}
                >
                  Record
                </ButtonLink>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  )
}
