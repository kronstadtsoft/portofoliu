import type { ValuationStamp } from '@portfolio/shared'
import { Form, Link } from 'react-router'
import { phrase, rich, said, t } from '../i18n/text'
import type { BuyZone, BuyZoneGap } from '../lib/buy-zone'
import { formatSignedPct } from '../lib/formats'
import type { Draft } from '../lib/ledger-fields'
import type { FieldErrors } from '../lib/payload-errors'
import { uncomparedBecause } from '../lib/research-detail'
import { CURRENCY_OPTIONS } from '../lib/select-options'
import { BuyZoneBand, ZoneEdges } from './bars'
import { DecimalField, FieldError, SelectField, TextareaField } from './form'
import { SectionTitle } from './research-ui'
import { AccentLink, Card, KICKER, Money, toneFor, useBusy } from './ui'

export const BUY_ZONE_HINT = phrase(
  'The zone is compared against the latest price only when both are in the same currency.',
)

function StampLine({ stamp, currency }: { stamp: ValuationStamp; currency: string }) {
  return (
    <p className="text-xs leading-relaxed text-ink-soft">
      {rich(
        stamp.basis === 'ev'
          ? 'Derived from the expected value of {money} per share.'
          : 'Derived from a value of {money} per share.',
        {
          money: (
            <Money market={true} amount={stamp.value} currency={currency} className="text-ink" />
          ),
        },
      )}
    </p>
  )
}

/** A refusal about the edges together lands on the group, not on one of its fields. */
const GROUP = 'buyZone'

export function BuyZoneFields({
  draft,
  errors,
  stamp,
  currency,
}: {
  draft: Draft
  errors: FieldErrors
  stamp: ValuationStamp | null
  currency: string
}) {
  const written = draft['buyZone.currency'] ?? ''
  return (
    <>
      <div>
        <div className="grid gap-5 sm:grid-cols-3">
          <DecimalField
            label={t('Zone low')}
            name="buyZone.low"
            defaultValue={draft['buyZone.low']}
            error={errors['buyZone.low']}
          />
          <DecimalField
            label={t('Zone high')}
            name="buyZone.high"
            defaultValue={draft['buyZone.high']}
            error={errors['buyZone.high']}
          />
          <SelectField
            label={t('Currency')}
            name="buyZone.currency"
            options={CURRENCY_OPTIONS}
            defaultValue={written === '' ? currency : written}
            error={errors['buyZone.currency']}
          />
        </div>
        <FieldError id={`${GROUP}-error`} message={errors[GROUP]} />
      </div>
      <TextareaField
        label={t('Why this range')}
        name="buyZone.rationaleNote"
        rows={2}
        defaultValue={draft['buyZone.rationaleNote']}
        error={errors['buyZone.rationaleNote']}
      />
      {stamp === null ? null : <StampLine stamp={stamp} currency={currency} />}
    </>
  )
}

function GapFigure({ gap }: { gap: BuyZoneGap }) {
  if (gap.inside) {
    return <span className="text-up">{t('In the zone')}</span>
  }
  return <span className={toneFor(gap.pct)}>{formatSignedPct(gap.pct)}</span>
}

export const ZONE_STALE = phrase('The valuation has moved since this zone was written.')

export const ZONE_STALE_ALERT = phrase(
  'The valuation has moved since this zone was written. The buy zone alert does not fire until the zone is written again.',
)

function StaleLine({ id, zoneAlert }: { id: string; zoneAlert: boolean }) {
  const busy = useBusy()
  const line = zoneAlert ? ZONE_STALE_ALERT : ZONE_STALE
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-flag">
      <span aria-hidden={true} className="size-1.5 rounded-full bg-flag" />
      <p className="max-w-prose">{said(line)}</p>
      <AccentLink to={`/research/${id}/edit`}>{t('Revisit it')}</AccentLink>
      <Form method="post">
        <input type="hidden" name="intent" value="confirm-zone" />
        <button
          type="submit"
          disabled={busy}
          className="text-accent underline-offset-2 hover:underline disabled:opacity-50"
        >
          {t('Confirm the zone')}
        </button>
      </Form>
    </div>
  )
}

export interface BuyZoneQuote {
  readonly price: number
  readonly currency: string
}

function ZoneBody({
  id,
  zone,
  gap,
  quote,
  quoteSymbol,
  zoneAlert,
  error,
}: {
  id: string
  zone: BuyZone
  gap: BuyZoneGap | null
  quote: BuyZoneQuote | null
  quoteSymbol: string | null
  zoneAlert: boolean
  error: string | null
}) {
  const currency = zone.currency ?? ''
  return (
    <Card className="px-5 py-4">
      {gap === null || quote === null ? (
        <p className="text-sm leading-relaxed text-ink-soft">
          {rich('Buy zone {zoneEdges}{uncomparedBecause}', {
            zoneEdges: <ZoneEdges low={zone.low} high={zone.high} currency={currency} />,
            uncomparedBecause: uncomparedBecause(
              quote === null ? null : quote.currency,
              quoteSymbol,
            ),
          })}
        </p>
      ) : (
        <>
          <p className={KICKER}>{t('Price vs zone')}</p>
          <p className="mt-1.5 font-display text-4xl font-medium tracking-tightest">
            <GapFigure gap={gap} />
          </p>
          <div className="mt-6">
            <BuyZoneBand price={quote.price} low={zone.low} high={zone.high} currency={currency} />
          </div>
        </>
      )}
      {zone.stale ? <StaleLine id={id} zoneAlert={zoneAlert} /> : null}
      {error === null ? null : (
        <p role="alert" className="mt-3 text-sm leading-relaxed text-down">
          {said(error)}
        </p>
      )}
      {zone.rationaleNote === null ? null : (
        <p className="mt-3 max-w-prose text-xs leading-relaxed text-ink-soft">
          {zone.rationaleNote}
        </p>
      )}
    </Card>
  )
}

export function BuyZoneSection({
  id,
  zone,
  gap,
  quote,
  quoteSymbol,
  zoneAlert,
  error,
}: {
  id: string
  zone: BuyZone | null
  gap: BuyZoneGap | null
  quote: BuyZoneQuote | null
  quoteSymbol: string | null
  zoneAlert: boolean
  error: string | null
}) {
  return (
    <section>
      <SectionTitle
        aside={
          zone === null ? undefined : (
            <Link
              to={`/research/${id}/edit`}
              className="underline-offset-2 hover:text-ink hover:underline"
            >
              {t('Edit the zone')}
            </Link>
          )
        }
      >
        {t('Buy zone')}
      </SectionTitle>
      {zone === null ? (
        <p className="max-w-prose text-sm leading-relaxed text-ink-soft">
          {rich(
            'No buy zone written yet. <a>Write one</a> and the distance from the latest price to it is drawn here.',
            { a: (inner) => <AccentLink to={`/research/${id}/edit`}>{inner}</AccentLink> },
          )}
        </p>
      ) : (
        <ZoneBody
          id={id}
          zone={zone}
          gap={gap}
          quote={quote}
          quoteSymbol={quoteSymbol}
          zoneAlert={zoneAlert}
          error={error}
        />
      )}
    </section>
  )
}
