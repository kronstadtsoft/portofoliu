import { MAX_CHECKLIST_TEMPLATE_ITEMS } from '@portfolio/shared'
import { t } from '../i18n/text'
import { settleKey, type TemplateItem } from './checklist-items'
import { asArray, asNumber, asRecord, asText } from './cms-json'
import type { Draft } from './ledger-fields'
import { EDITED_FROM, orNull, textOf } from './ledger-fields'

export interface TemplateChoice {
  readonly id: number
  readonly name: string
}

export interface TemplateDoc extends TemplateChoice {
  readonly description: string | null
  readonly items: readonly TemplateItem[]
  readonly updatedAt: string | null
}

export function readTemplateItems(value: unknown): readonly TemplateItem[] {
  return asArray(value).flatMap((entry, index) => {
    const row = asRecord(entry)
    const label = asText(row?.['label'])
    if (row === null || label === null) {
      return []
    }
    return [
      {
        key: asText(row['key']) ?? `item${index}`,
        label,
        hint: asText(row['hint']),
      },
    ]
  })
}

export function readTemplate(doc: Record<string, unknown>): TemplateDoc | null {
  const id = asNumber(doc['id'])
  if (id === null) {
    return null
  }
  return {
    id,
    name: asText(doc['name']) ?? t('Checklist {id}', { id }),
    description: asText(doc['description']),
    items: readTemplateItems(doc['items']),
    updatedAt: asText(doc['updatedAt']),
  }
}

export function templateItemRowsOf(form: FormData): readonly TemplateItem[] {
  const taken = new Set<string>()
  const rows: TemplateItem[] = []
  for (let index = 0; index < MAX_CHECKLIST_TEMPLATE_ITEMS; index += 1) {
    const prefix = `items.${index}`
    const label = textOf(form, `${prefix}.label`)
    const key = textOf(form, `${prefix}.key`)
    const hint = orNull(textOf(form, `${prefix}.hint`))
    if (label !== '' || key !== '' || hint !== null) {
      const settled = settleKey(key, label, taken)
      rows.push({ key: settled, label: label === '' ? settled : label, hint })
    }
  }
  return rows
}

export function templateBody(form: FormData): Record<string, unknown> {
  return {
    name: textOf(form, 'name'),
    description: orNull(textOf(form, 'description')),
    items: [...templateItemRowsOf(form)],
  }
}

export function templateDraft(template: TemplateDoc): Draft {
  const draft: Record<string, string> = {
    [EDITED_FROM]: template.updatedAt ?? '',
    name: template.name,
    description: template.description ?? '',
  }
  template.items.slice(0, MAX_CHECKLIST_TEMPLATE_ITEMS).forEach((item, index) => {
    draft[`items.${index}.key`] = item.key
    draft[`items.${index}.label`] = item.label
    draft[`items.${index}.hint`] = item.hint ?? ''
  })
  return draft
}

export interface TemplateItemSeed {
  readonly rowKey: string
  readonly key: string
  readonly label: string
  readonly hint: string
  readonly errorPrefix: string | null
}

export function templateItemSeeds(draft: Draft): readonly TemplateItemSeed[] {
  const seeds: TemplateItemSeed[] = []
  let posted = 0
  for (let index = 0; index < MAX_CHECKLIST_TEMPLATE_ITEMS; index += 1) {
    const prefix = `items.${index}`
    const fields = ['key', 'label', 'hint'].map((field) => draft[`${prefix}.${field}`])
    if (fields.some((value) => value !== undefined)) {
      const [key = '', label = '', hint = ''] = fields
      const written = [key, label, hint].some((value) => value.trim() !== '')
      seeds.push({
        rowKey: `row-${index}`,
        key,
        label,
        hint,
        errorPrefix: written ? `items.${posted}` : null,
      })
      posted += written ? 1 : 0
    }
  }
  return seeds
}
