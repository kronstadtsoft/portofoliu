import {
  ALERT_RULE_LABELS,
  ALERTS_ANCHOR,
  type AlertRule,
  DEFAULT_ALERT_COOLDOWN_HOURS,
  isPriceAlertRule,
  MIN_ALERT_COOLDOWN_HOURS,
  THRESHOLD_ALERT_RULES,
} from '@portfolio/shared'
import { useState } from 'react'
import { Form, Link } from 'react-router'
import { phrase, said, t } from '../i18n/text'
import { type AlertBoard, type AlertLine, subjectNoun } from '../lib/alerts'
import { type FormFailure, failureLines } from '../lib/payload-errors'
import { CURRENCY_CHOICES } from '../lib/select-options'
import { ConfirmForm, RowForm } from './alert-forms'
import { DecimalField, Disclosure, FailureNotice, NumberField, SelectField } from './form'
import { SectionTitle } from './research-ui'
import { Button, Card, QUIET_LINK, useBusy } from './ui'

const RULE_OPTIONS = THRESHOLD_ALERT_RULES.map((rule) => ({
  value: rule,
  label: ALERT_RULE_LABELS[rule],
}))

const FIRST_RULE: AlertRule = THRESHOLD_ALERT_RULES[0]

const RULE_GRID = 'grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_auto]'

const PRICE_RULE_GRID = 'grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_7rem_8rem_auto]'

export const ALERT_DELETE_NOTE = phrase(
  'Alerts it already sent stay in the inbox; they just lose their link to this rule.',
)

export function nothingWatched(noun: string): string {
  return t(
    'Nothing is watched on this {noun} yet. An alert reads the latest price and fires when the price arrives from the other side of the line. It then does not fire again for its cooldown, and a crossing that lands inside that window goes unreported.',
    { noun },
  )
}

export function AlertRow({
  row,
  subject,
}: {
  row: AlertLine
  /** What the alert watches, on a page with more than one such thing. */
  subject?: string
}) {
  const about = subject === undefined ? undefined : `${subject}, ${row.sentence}`
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 py-2.5">
      <div className="min-w-0">
        <p className="text-sm leading-relaxed">{row.sentence}</p>
        <p className="mt-0.5 text-xs text-ink-faint">
          {row.cooldown} · {row.lastFired}
          {row.paused ? t(' · paused') : ''}
        </p>
        {row.warning === null ? null : (
          <p className="mt-1 max-w-prose text-xs leading-relaxed text-flag">{row.warning}</p>
        )}
      </div>
      <div className="flex items-baseline gap-4">
        <RowForm
          intent="alert-pause"
          alertId={row.id}
          about={about}
          extra={{ name: 'active', value: row.paused ? 'true' : 'false' }}
        >
          {row.paused ? t('Resume') : t('Pause')}
        </RowForm>
        <ConfirmForm
          summary={t('Delete')}
          summaryLabel={about === undefined ? undefined : `${t('Delete')}: ${about}`}
          note={said(ALERT_DELETE_NOTE)}
          confirm={t('Yes, delete this alert')}
        >
          <input type="hidden" name="intent" value="alert-delete" />
          <input type="hidden" name="alertId" value={row.id} />
        </ConfirmForm>
      </div>
    </li>
  )
}

function ZoneAlertAction({ blocked }: { blocked: string | null }) {
  const busy = useBusy()
  if (blocked !== null) {
    return <p className="max-w-prose text-sm leading-relaxed text-ink-soft">{said(blocked)}</p>
  }
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="alert-zone" />
      <Button variant="quiet" disabled={busy}>
        {t('Alert me when it enters the buy zone')}
      </Button>
    </Form>
  )
}

function ThresholdRuleForm({ failure, currency }: { failure: FormFailure; currency: string }) {
  const errors = failure.fields
  const busy = useBusy()
  const [rule, setRule] = useState<AlertRule>(FIRST_RULE)
  const priced = isPriceAlertRule(rule)
  return (
    <Disclosure
      summary={t('Add an alert rule')}
      open={failureLines(failure).length > 0}
      className="border-t border-hairline pt-4"
    >
      <Form method="post" className="space-y-4">
        <FailureNotice failure={failure} />
        <input type="hidden" name="intent" value="alert-threshold" />
        <div className={priced ? PRICE_RULE_GRID : RULE_GRID}>
          <SelectField
            label={t('Rule')}
            name="rule"
            options={RULE_OPTIONS}
            value={rule}
            onPick={(picked) => {
              setRule(picked as AlertRule)
            }}
            error={errors['rule']}
          />
          <DecimalField label={t('Threshold')} name="threshold" error={errors['threshold']} />
          {priced ? (
            <SelectField
              label={t('Currency')}
              name="currency"
              options={CURRENCY_CHOICES}
              defaultValue={currency}
              error={errors['currency']}
            />
          ) : null}
          <NumberField
            label={t('Cooldown, hours')}
            name="cooldownHours"
            step="1"
            min={MIN_ALERT_COOLDOWN_HOURS}
            defaultValue={String(DEFAULT_ALERT_COOLDOWN_HOURS)}
            error={errors['cooldownHours']}
          />
          <div className="flex items-end pb-1">
            <Button variant="quiet" disabled={busy}>
              {t('Add rule')}
            </Button>
          </div>
        </div>
      </Form>
    </Disclosure>
  )
}

function AlertActions({
  board,
  currency,
  failure,
}: {
  board: AlertBoard
  currency: string
  failure: FormFailure
}) {
  return (
    <>
      {board.subject !== 'research' || board.watchingZone ? null : (
        <ZoneAlertAction blocked={board.zoneBlocked} />
      )}
      <ThresholdRuleForm
        key={board.rows.map((row) => row.id).join(',')}
        failure={failure}
        currency={currency}
      />
    </>
  )
}

export function AlertsSection({
  board,
  currency,
  failure,
}: {
  board: AlertBoard
  currency: string
  failure: FormFailure
}) {
  return (
    <section id={ALERTS_ANCHOR} className="scroll-mt-6">
      <SectionTitle>{t('Alerts')}</SectionTitle>
      <Card className="space-y-4 px-5 py-4">
        {board.rows.length === 0 ? (
          <p className="max-w-prose text-sm leading-relaxed text-ink-soft">
            {nothingWatched(subjectNoun(board.subject))}
          </p>
        ) : (
          <ul className="divide-y divide-hairline">
            {board.rows.map((row) => (
              <AlertRow key={row.id} row={row} />
            ))}
          </ul>
        )}
        {board.rows.length === 0 ? null : (
          <p className="text-xs">
            <Link to="/alerts" className={QUIET_LINK}>
              {t('See all your alerts')}
            </Link>
          </p>
        )}
        {board.blocked === null ? (
          <AlertActions board={board} currency={currency} failure={failure} />
        ) : (
          <p className="max-w-prose text-sm leading-relaxed text-ink-soft">{said(board.blocked)}</p>
        )}
      </Card>
    </section>
  )
}
