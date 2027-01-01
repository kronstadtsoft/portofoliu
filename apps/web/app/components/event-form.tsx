import { said, t } from '../i18n/text'
import {
  NOT_LINKED,
  REPEAT_OPTIONS,
  SUBJECT_HINT,
  type SubjectGroups,
  selectGroupsOf,
  TYPE_OPTIONS,
} from '../lib/event-fields'
import type { Draft } from '../lib/ledger-fields'
import type { FieldErrors } from '../lib/payload-errors'
import { DateField, SelectField, TextareaField, TextField } from './form'

export function EventFields({
  draft,
  errors,
  subjects,
}: {
  draft: Draft
  errors: FieldErrors
  subjects: SubjectGroups
}) {
  return (
    <>
      <TextField
        label={t('Title')}
        name="title"
        required={true}
        defaultValue={draft['title']}
        error={errors['title']}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <DateField
          label={t('Date')}
          name="date"
          required={true}
          defaultValue={draft['date']}
          error={errors['date']}
        />
        <SelectField
          label={t('Type')}
          name="type"
          options={TYPE_OPTIONS}
          defaultValue={draft['type'] ?? 'custom'}
          error={errors['type']}
        />
      </div>
      <SelectField
        label={t('Link to')}
        name="subject"
        options={[NOT_LINKED]}
        groups={selectGroupsOf(subjects)}
        defaultValue={draft['subject'] ?? ''}
        hint={said(SUBJECT_HINT)}
        error={errors['subject']}
      />
      <SelectField
        label={t('Repeats')}
        name="repeats"
        options={REPEAT_OPTIONS}
        defaultValue={draft['repeats'] ?? ''}
        hint={t('When you mark it done, the next one is added to the calendar.')}
        error={errors['repeats']}
      />
      <TextareaField
        label={t('Notes')}
        name="notes"
        rows={3}
        defaultValue={draft['notes']}
        error={errors['notes']}
      />
    </>
  )
}
