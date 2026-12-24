import { isTrade } from '@portfolio/shared'
import { useEffect, useState } from 'react'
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
} from './form'

const PICK_A_HOLDING = { value: '', label: 'Pick a holding' }

const BY_HAND_NOTE =
  'This holding is valued by hand. Its value stays as it is, so update that on the holding too.'

/** Before the page's script runs, every field is shown: a type that has no units ignores them. */
function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => {
    setHydrated(true)
  }, [])
  return hydrated
}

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
  const [picked, setPicked] = useState(draft['holding'] ?? '')
  const hydrated = useHydrated()
  const holding = holdings?.find(({ value }) => value === picked)
  const trade = !hydrated || isTrade(type)
  const notes = draft['notes'] ?? ''
  const untouched = picked === (draft['holding'] ?? picked)
  const currency = (untouched ? draft['paid.currency'] : null) ?? holding?.currency ?? baseCurrency
  return (
    <>
      {holdings === null ? null : (
        <SelectField
          label="Holding"
          name="holding"
          options={[PICK_A_HOLDING, ...holdings]}
          value={picked}
          onPick={setPicked}
          error={errors['holding']}
        />
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          label="Type"
          name="type"
          options={TYPE_OPTIONS}
          defaultValue={type}
          onPick={(next) => {
            setType(transactionTypeOf(next))
          }}
          error={errors['type']}
        />
        <DateField
          label="Date"
          name="date"
          required={true}
          defaultValue={draft['date']}
          error={errors['date']}
        />
      </div>
      <div hidden={!trade}>
        <DecimalField
          label="Quantity"
          name="quantity"
          defaultValue={draft['quantity']}
          hint="The units bought or sold."
          error={errors['quantity']}
        />
      </div>
      <MoneyField
        label="Amount"
        name="paid"
        amount={draft['paid.amount']}
        currency={currency}
        hint={AMOUNT_HINTS[type]}
        errors={errors}
      />
      {holdings === null ? null : (
        <div hidden={!trade} className="space-y-2">
          <CheckboxField
            label="The holding already includes this"
            name="included"
            defaultChecked={draft['included'] === 'true'}
            hint="Leave it off to change the quantity and cost of the holding now. Turn it on for past trades that its quantity already counts."
          />
          {holding?.byHand === true ? (
            <p className="text-xs text-ink-soft">{BY_HAND_NOTE}</p>
          ) : null}
        </div>
      )}
      <Disclosure summary="Notes" open={notes !== ''}>
        <TextareaField label="Notes" name="notes" defaultValue={notes} error={errors['notes']} />
      </Disclosure>
    </>
  )
}
