import { ACCOUNT_TYPE_LABELS, ACCOUNT_TYPES } from '@portfolio/shared'
import type { Draft } from '../lib/ledger-fields'
import type { FieldErrors } from '../lib/payload-errors'
import { CURRENCY_OPTIONS, optionsFrom } from '../lib/select-options'
import { Disclosure, SelectField, TextareaField, TextField } from './form'

const TYPE_OPTIONS = optionsFrom(ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS)

export function AccountFields({ draft, errors }: { draft: Draft; errors: FieldErrors }) {
  const notes = draft['notes'] ?? ''
  return (
    <>
      <TextField
        label="Name"
        name="name"
        required={true}
        defaultValue={draft['name']}
        error={errors['name']}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          label="Type"
          name="type"
          options={TYPE_OPTIONS}
          defaultValue={draft['type'] ?? 'broker'}
          error={errors['type']}
        />
        <SelectField
          label="Currency"
          name="currency"
          options={CURRENCY_OPTIONS}
          defaultValue={draft['currency']}
          hint="What the account itself is denominated in."
          error={errors['currency']}
        />
      </div>
      <TextField
        label="Institution"
        name="institution"
        defaultValue={draft['institution']}
        placeholder="Optional"
        error={errors['institution']}
      />
      <Disclosure summary="Notes" open={notes !== '' || errors['notes'] !== undefined}>
        <TextareaField label="Notes" name="notes" defaultValue={notes} error={errors['notes']} />
      </Disclosure>
    </>
  )
}
