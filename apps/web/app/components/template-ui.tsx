import { MAX_CHECKLIST_TEMPLATE_ITEMS } from '@portfolio/shared'
import { useState } from 'react'
import { type TemplateItemSeed, templateItemSeeds } from '../lib/checklist-templates'
import type { Draft } from '../lib/ledger-fields'
import type { FieldErrors } from '../lib/payload-errors'
import { TextareaField, TextField } from './form'

const EMPTY_SEED = { key: '', label: '', hint: '', errorPrefix: null }

export const KEY_HINT =
  'Left blank, a key is derived from the label. Ticks and evidence follow the key when a note ' +
  'switches template, so keep it once it is in use.'

function TemplateEditorRow({
  seed,
  index,
  errors,
  onRemove,
}: {
  seed: TemplateItemSeed
  index: number
  errors: FieldErrors
  onRemove: () => void
}) {
  const prefix = `items.${index}`
  const errorFor = (field: string): string | undefined =>
    seed.errorPrefix === null ? undefined : errors[`${seed.errorPrefix}.${field}`]
  return (
    <li className="rounded-md border border-hairline px-4 py-3.5">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto]">
        <TextField
          label="Label"
          name={`${prefix}.label`}
          defaultValue={seed.label}
          placeholder="Durable moat"
          error={errorFor('label')}
        />
        <TextField
          label="Key"
          name={`${prefix}.key`}
          mono={true}
          defaultValue={seed.key}
          placeholder="Optional"
          error={errorFor('key')}
        />
        <div className="flex items-end pb-1">
          <button
            type="button"
            onClick={onRemove}
            className="text-xs text-ink-faint underline-offset-2 hover:text-down hover:underline"
          >
            Remove
          </button>
        </div>
      </div>
      <div className="mt-3">
        <TextField
          label="Hint"
          name={`${prefix}.hint`}
          defaultValue={seed.hint}
          placeholder="Optional — what this item is really asking"
          error={errorFor('hint')}
        />
      </div>
    </li>
  )
}

export function TemplateFields({ draft, errors }: { draft: Draft; errors: FieldErrors }) {
  const [seeds, setSeeds] = useState<readonly TemplateItemSeed[]>(() => templateItemSeeds(draft))
  const [nextKey, setNextKey] = useState(MAX_CHECKLIST_TEMPLATE_ITEMS)

  const add = () => {
    setSeeds((current) => [...current, { ...EMPTY_SEED, rowKey: `row-${nextKey}` }])
    setNextKey((current) => current + 1)
  }

  return (
    <div className="space-y-5">
      <TextField
        label="Name"
        name="name"
        required={true}
        defaultValue={draft['name']}
        placeholder="Quality compounder"
        error={errors['name']}
      />
      <TextareaField
        label="Description"
        name="description"
        rows={2}
        defaultValue={draft['description']}
        hint="One paragraph: the reading this checklist belongs to."
        error={errors['description']}
      />
      <div className="space-y-4">
        <p className="text-xs text-ink-faint">{KEY_HINT}</p>
        {seeds.length === 0 ? (
          <p className="max-w-prose text-sm leading-relaxed text-ink-soft">
            No items yet. Write the tests a business has to pass, one item for each test.
          </p>
        ) : (
          <ul className="space-y-3">
            {seeds.map((seed, index) => (
              <TemplateEditorRow
                key={seed.rowKey}
                seed={seed}
                index={index}
                errors={errors}
                onRemove={() => {
                  setSeeds((current) => current.filter((row) => row.rowKey !== seed.rowKey))
                }}
              />
            ))}
          </ul>
        )}
        {seeds.length >= MAX_CHECKLIST_TEMPLATE_ITEMS ? (
          <p className="text-xs text-ink-faint">Twenty items is the most a template carries.</p>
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
    </div>
  )
}
