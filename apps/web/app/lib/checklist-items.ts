import { MAX_RESEARCH_CHECKLIST_ITEMS } from '@portfolio/shared'
import { asArray, asFlag, asRecord, asText } from './cms-json'
import type { Draft } from './ledger-fields'
import { orNull, textOf } from './ledger-fields'

export interface ChecklistItemRow {
  readonly key: string
  readonly label: string
  readonly checked: boolean
  readonly note: string | null
}

export interface TemplateItem {
  readonly key: string
  readonly label: string
  readonly hint: string | null
}

export interface ChecklistScore {
  readonly met: number
  readonly total: number
}

const WORD = /[A-Za-z0-9]+/g

function uniqueKey(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) {
    return base
  }
  let suffix = 2
  while (taken.has(`${base}${suffix}`)) {
    suffix += 1
  }
  return `${base}${suffix}`
}

export function keyFromLabel(label: string, taken: ReadonlySet<string>): string {
  const words = label.toLowerCase().match(WORD) ?? []
  const camel = words
    .map((word, index) => (index === 0 ? word : `${word[0]?.toUpperCase() ?? ''}${word.slice(1)}`))
    .join('')
  return uniqueKey(camel === '' ? 'item' : camel, taken)
}

export function settleKey(key: string, label: string, taken: Set<string>): string {
  const settled = key === '' ? keyFromLabel(label, taken) : uniqueKey(key, taken)
  taken.add(settled)
  return settled
}

export function readChecklistItems(value: unknown): readonly ChecklistItemRow[] {
  return asArray(value).flatMap((entry, index) => {
    const row = asRecord(entry)
    const label = asText(row?.['label'])
    if (row === null || label === null) {
      return []
    }
    return [
      {
        key: asText(row['key']) ?? `item-${index}`,
        label,
        checked: asFlag(row['checked']),
        note: asText(row['note']),
      },
    ]
  })
}

export function checklistScore(items: readonly ChecklistItemRow[]): ChecklistScore {
  return { met: items.filter((item) => item.checked).length, total: items.length }
}

export function attachTemplate(
  current: readonly ChecklistItemRow[],
  template: readonly TemplateItem[],
): readonly ChecklistItemRow[] {
  const held = new Map(current.map((row) => [row.key, row]))
  return template.slice(0, MAX_RESEARCH_CHECKLIST_ITEMS).map((item) => {
    const kept = held.get(item.key)
    return {
      key: item.key,
      label: item.label,
      checked: kept?.checked ?? false,
      note: kept?.note ?? null,
    }
  })
}

export function checklistItemsFor(
  posted: readonly ChecklistItemRow[],
  template: readonly TemplateItem[] | null,
): readonly ChecklistItemRow[] {
  return template === null || template.length === 0 ? posted : attachTemplate(posted, template)
}

function writtenAt(draft: Draft, index: number): boolean {
  return ['key', 'label', 'checked', 'note'].some(
    (field) => draft[`checklist.${index}.${field}`] !== undefined,
  )
}

export function checklistRowsOf(form: FormData): readonly ChecklistItemRow[] {
  const taken = new Set<string>()
  const rows: ChecklistItemRow[] = []
  for (let index = 0; index < MAX_RESEARCH_CHECKLIST_ITEMS; index += 1) {
    const prefix = `checklist.${index}`
    const key = textOf(form, `${prefix}.key`)
    const label = textOf(form, `${prefix}.label`)
    const note = orNull(textOf(form, `${prefix}.note`))
    if (label !== '' || key !== '' || note !== null) {
      const settled = settleKey(key, label, taken)
      rows.push({
        key: settled,
        label: label === '' ? settled : label,
        checked: form.get(`${prefix}.checked`) === 'true',
        note,
      })
    }
  }
  return rows
}

export function checklistDraft(items: readonly ChecklistItemRow[]): Draft {
  const draft: Record<string, string> = {}
  items.slice(0, MAX_RESEARCH_CHECKLIST_ITEMS).forEach((item, index) => {
    const prefix = `checklist.${index}`
    draft[`${prefix}.key`] = item.key
    draft[`${prefix}.label`] = item.label
    draft[`${prefix}.checked`] = item.checked ? 'true' : ''
    draft[`${prefix}.note`] = item.note ?? ''
  })
  return draft
}

export interface ChecklistSeed {
  readonly rowKey: string
  readonly key: string
  readonly label: string
  readonly checked: boolean
  readonly note: string
}

export function checklistSeeds(draft: Draft): readonly ChecklistSeed[] {
  const seeds: ChecklistSeed[] = []
  for (let index = 0; index < MAX_RESEARCH_CHECKLIST_ITEMS; index += 1) {
    const prefix = `checklist.${index}`
    if (writtenAt(draft, index)) {
      seeds.push({
        rowKey: `row-${index}`,
        key: draft[`${prefix}.key`] ?? '',
        label: draft[`${prefix}.label`] ?? '',
        checked: draft[`${prefix}.checked`] === 'true',
        note: draft[`${prefix}.note`] ?? '',
      })
    }
  }
  return seeds
}
