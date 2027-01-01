import { isIncome, isTrade } from '@portfolio/shared'
import { useState } from 'react'
import { phrase, said, t } from '../i18n/text'
import type { Draft } from '../lib/ledger-fields'
import type { FieldErrors } from '../lib/payload-errors'
import {
  AMOUNT_HINTS,
  type HoldingChoice,
  TYPE_OPTIONS,
  transactionTypeOf,
} from '../lib/transactions'
import {
  CheckboxField,
  DateField,
  DecimalField,
  Disclosure,
  MoneyField,
  SelectField,
  TextareaField,
  useHydrated,
} from './form'

const PICK_A_HOLDING = { value: '', label: phrase('Pick a holding') }

const BY_HAND_NOTE = phrase(
  'This holding is valued by hand. Its value stays as it is, so update that on the holding too.',
)

/** The fields of a transaction. With `holdings` it is a new one, which also picks its holding. */
export function TransactionFields({
  draft,
  errors,
  baseCurrency,
  holdings = null,
}: {
  draft: Draft
  errors: FieldErrors
  baseCurrency: string
  holdings?: readonly HoldingChoice[] | null
}) {
  const [type, setType] = useState(transactionTypeOf(draft['type']))
  const opened = draft['holding'] ?? ''
  const [picked, setPicked] = useState(opened)
  const hydrated = useHydrated()
  const holding = holdings?.find(({ value }) => value === picked)
  const trade = !hydrated || isTrade(type)
  const income = !hydrated || isIncome(type)
  const notes = draft['notes'] ?? ''
  const currency =
    (picked === opened ? draft['paid.currency'] : null) ?? holding?.currency ?? baseCurrency
  return (
    <>
      {holdings === null ? null : (
        <SelectField
          label={t('Holding')}
          name="holding"
          options={[PICK_A_HOLDING, ...holdings]}
          value={picked}
          onPick={setPicked}
          error={errors['holding']}
        />
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          label={t('Type')}
          name="type"
          options={TYPE_OPTIONS}
          defaultValue={type}
          onPick={(next) => {
            setType(transactionTypeOf(next))
          }}
          error={errors['type']}
        />
        <DateField
          label={t('Date')}
          name="date"
          required={true}
          defaultValue={draft['date']}
          error={errors['date']}
        />
      </div>
      <div hidden={!trade}>
        <DecimalField
          label={t('Quantity')}
          name="quantity"
          defaultValue={draft['quantity']}
          hint={t('The units bought or sold.')}
          error={errors['quantity']}
        />
      </div>
      <MoneyField
        label={t('Amount')}
        name="paid"
        amount={draft['paid.amount']}
        currency={currency}
        hint={said(AMOUNT_HINTS[type])}
        errors={errors}
      />
      <div hidden={!income}>
        <DecimalField
          label={t('Tax withheld')}
          name="taxWithheld"
          defaultValue={draft['taxWithheld']}
          hint={t('Optional, in the same currency. It is not part of the amount above.')}
          error={errors['taxWithheld']}
        />
      </div>
      {holdings === null ? null : (
        <div hidden={!trade} className="space-y-2">
          <CheckboxField
            label={t('The holding already includes this')}
            name="included"
            defaultChecked={draft['included'] === 'true'}
            hint={t(
              'Leave it off to change the quantity and cost of the holding now. Turn it on for past trades that its quantity already counts.',
            )}
          />
          {holding?.byHand === true ? (
            <p className="text-xs text-ink-soft">{said(BY_HAND_NOTE)}</p>
          ) : null}
        </div>
      )}
      <Disclosure summary={t('Notes')} open={notes !== ''}>
        <TextareaField
          label={t('Notes')}
          name="notes"
          defaultValue={notes}
          error={errors['notes']}
        />
      </Disclosure>
    </>
  )
}
