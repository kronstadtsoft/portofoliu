import { MAX_RESEARCH_CHECKLIST_ITEMS } from '@portfolio/shared'
import { useState } from 'react'
import { Link } from 'react-router'
import { type ChecklistSeed, checklistSeeds } from '../lib/checklist-items'
import type { TemplateChoice } from '../lib/checklist-templates'
import type { Draft } from '../lib/ledger-fields'
import type { FieldErrors } from '../lib/payload-errors'
import { controlClass, SelectField, TextField } from './form'

const NO_TEMPLATE = ''

const EMPTY_SEED = { key: '', label: '', checked: false, note: '' }

export const TEMPLATE_HINT =
  'Choosing another template copies its items onto this note when you save, keeping the tick ' +
  'and the evidence of anything the two share. Editing the template later never rewrites ' +
  'this note.'

function ChecklistEditorRow({
  seed,
  index,
  onRemove,
}: {
  seed: ChecklistSeed
  index: number
  onRemove: () => void
}) {
  const prefix = `checklist.${index}`
  return (
    <li className="rounded-md border border-hairline px-4 py-3.5">
      <input type="hidden" name={`${prefix}.key`} defaultValue={seed.key} />
      <div className="flex items-end gap-3">
        <label htmlFor={`${prefix}.checked`} className="flex items-center pb-2.5">
          <input
            id={`${prefix}.checked`}
            name={`${prefix}.checked`}
            type="checkbox"
            value="true"
            defaultChecked={seed.checked}
            className="size-4 shrink-0 accent-accent"
          />
          <span className="sr-only">{seed.label === '' ? 'Met' : `${seed.label} — met`}</span>
        </label>
        <div className="min-w-0 flex-1">
          <TextField label="Item" name={`${prefix}.label`} defaultValue={seed.label} />
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="pb-2 text-xs text-ink-faint underline-offset-2 hover:text-down hover:underline"
        >
          Remove
        </button>
      </div>
      <label htmlFor={`${prefix}.note`} className="mt-2.5 block">
        <span className="sr-only">
          {seed.label === '' ? 'Evidence' : `${seed.label} — evidence`}
        </span>
        <input
          id={`${prefix}.note`}
          name={`${prefix}.note`}
          type="text"
          defaultValue={seed.note}
          placeholder="Evidence, in a few words"
          className={controlClass(false, 'text-xs')}
        />
      </label>
    </li>
  )
}

export function ChecklistFields({
  draft,
  errors,
  templates,
}: {
  draft: Draft
  errors: FieldErrors
  templates: readonly TemplateChoice[]
}) {
  const [seeds, setSeeds] = useState<readonly ChecklistSeed[]>(() => checklistSeeds(draft))
  const [nextKey, setNextKey] = useState(MAX_RESEARCH_CHECKLIST_ITEMS)

  const add = () => {
    setSeeds((current) => [...current, { ...EMPTY_SEED, rowKey: `row-${nextKey}` }])
    setNextKey((current) => current + 1)
  }

  return (
    <div className="space-y-4">
      <SelectField
        label="Template"
        name="checklistTemplate"
        options={[
          { value: NO_TEMPLATE, label: 'No template' },
          ...templates.map((template) => ({
            value: String(template.id),
            label: template.name,
          })),
        ]}
        defaultValue={draft['checklistTemplate'] ?? NO_TEMPLATE}
        hint={TEMPLATE_HINT}
        error={errors['checklistTemplate']}
      />
      <p className="text-xs text-ink-faint">
        <Link to="/templates" className="text-accent underline underline-offset-2">
          Manage templates
        </Link>
      </p>
      {seeds.length === 0 ? (
        <p className="max-w-prose text-sm leading-relaxed text-ink-soft">
          Nothing to answer yet. Attach a template above, or write the tests this business has to
          pass one at a time.
        </p>
      ) : (
        <ul className="space-y-3">
          {seeds.map((seed, index) => (
            <ChecklistEditorRow
              key={seed.rowKey}
              seed={seed}
              index={index}
              onRemove={() => {
                setSeeds((current) => current.filter((row) => row.rowKey !== seed.rowKey))
              }}
            />
          ))}
        </ul>
      )}
      {seeds.length >= MAX_RESEARCH_CHECKLIST_ITEMS ? (
        <p className="text-xs text-ink-faint">Thirty items is the most one note carries.</p>
      ) : (
        <button
          type="button"
          onClick={add}
          className="text-sm text-accent underline underline-offset-2"
        >
          Add an item
        </button>
      )}
    </div>
  )
}
