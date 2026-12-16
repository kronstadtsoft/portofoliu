import { describe, expect, it } from 'vitest'
import {
  attachTemplate,
  type ChecklistItemRow,
  checklistDraft,
  checklistItemsFor,
  checklistRowsOf,
  checklistScore,
  checklistSeeds,
  keyFromLabel,
  readChecklistItems,
  type TemplateItem,
} from '../app/lib/checklist-items'

const item = (key: string, label: string): TemplateItem => ({ key, label, hint: null })

const QUALITY: readonly TemplateItem[] = [
  item('durableMoat', 'Durable moat'),
  item('highRoic', 'High ROIC'),
  item('pricingPower', 'Pricing power'),
]

const DOWNSIDE: readonly TemplateItem[] = [
  item('durableMoat', 'Durable moat'),
  item('forcedSeller', 'Is a forced seller present?'),
]

const answered: readonly ChecklistItemRow[] = [
  { key: 'durableMoat', label: 'Durable moat', checked: true, note: 'Only credible supplier.' },
  { key: 'highRoic', label: 'High ROIC', checked: false, note: null },
  { key: 'ownIdea', label: 'A row I wrote myself', checked: true, note: 'Mine.' },
]

const form = (fields: Record<string, string>): FormData => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) {
    data.set(name, value)
  }
  return data
}

describe('readChecklistItems', () => {
  it('keeps every labelled row and drops what has no label', () => {
    const rows = readChecklistItems([
      { key: 'durableMoat', label: 'Durable moat', checked: true, note: 'Evidence.' },
      { key: 'orphan' },
      'not a row',
    ])

    expect(rows).toEqual([
      { key: 'durableMoat', label: 'Durable moat', checked: true, note: 'Evidence.' },
    ])
  })

  it('gives a key-less row a stable key so a list can key on it', () => {
    expect(readChecklistItems([{ label: 'Durable moat' }])[0]?.key).toBe('item-0')
  })
})

describe('checklistScore', () => {
  it('counts the ticks against the rows the note actually carries', () => {
    expect(checklistScore(answered)).toEqual({ met: 2, total: 3 })
  })

  it('reports a zero total for a note with no items, rather than a zero score', () => {
    expect(checklistScore([])).toEqual({ met: 0, total: 0 })
  })
})

describe('attachTemplate', () => {
  it('copies a fresh template in unticked, with the labels as written', () => {
    expect(attachTemplate([], QUALITY)).toEqual([
      { key: 'durableMoat', label: 'Durable moat', checked: false, note: null },
      { key: 'highRoic', label: 'High ROIC', checked: false, note: null },
      { key: 'pricingPower', label: 'Pricing power', checked: false, note: null },
    ])
  })

  it('re-attaching the same template preserves every tick and note', () => {
    const merged = attachTemplate(answered, QUALITY)

    expect(merged[0]).toEqual({
      key: 'durableMoat',
      label: 'Durable moat',
      checked: true,
      note: 'Only credible supplier.',
    })
    expect(merged[1]).toEqual({
      key: 'highRoic',
      label: 'High ROIC',
      checked: false,
      note: null,
    })
  })

  it('switching template keeps the shared keys and starts the new ones clean', () => {
    expect(attachTemplate(answered, DOWNSIDE)).toEqual([
      {
        key: 'durableMoat',
        label: 'Durable moat',
        checked: true,
        note: 'Only credible supplier.',
      },
      {
        key: 'forcedSeller',
        label: 'Is a forced seller present?',
        checked: false,
        note: null,
      },
    ])
  })

  it('drops the rows the new template does not ask for', () => {
    expect(attachTemplate(answered, DOWNSIDE).map((row) => row.key)).not.toContain('ownIdea')
  })

  it('takes the template’s wording, never the wording the note was carrying', () => {
    const renamed = [item('durableMoat', 'Durable moat, restated')]

    expect(attachTemplate(answered, renamed)[0]?.label).toBe('Durable moat, restated')
  })
})

describe('checklistItemsFor', () => {
  it('leaves the posted rows alone when no template is being attached', () => {
    expect(checklistItemsFor(answered, null)).toEqual(answered)
  })

  it('copies the template over the posted rows when one is being attached', () => {
    expect(checklistItemsFor(answered, DOWNSIDE).map((row) => row.key)).toEqual([
      'durableMoat',
      'forcedSeller',
    ])
  })

  it('keeps every answer when the template being attached asks nothing', () => {
    expect(checklistItemsFor(answered, [])).toEqual(answered)
  })
})

describe('keyFromLabel', () => {
  it('camel-cases a label into a key', () => {
    expect(keyFromLabel('Sustained high ROIC', new Set())).toBe('sustainedHighRoic')
  })

  it('numbers a key that is already taken rather than colliding', () => {
    expect(keyFromLabel('Durable moat', new Set(['durableMoat']))).toBe('durableMoat2')
  })

  it('falls back to a name when the label has nothing word-like in it', () => {
    expect(keyFromLabel('— ?', new Set())).toBe('item')
  })
})

describe('checklistRowsOf', () => {
  it('reads the posted rows, ticking only what was checked', () => {
    const rows = checklistRowsOf(
      form({
        'checklist.0.key': 'durableMoat',
        'checklist.0.label': 'Durable moat',
        'checklist.0.checked': 'true',
        'checklist.0.note': 'Evidence.',
        'checklist.1.key': 'highRoic',
        'checklist.1.label': 'High ROIC',
        'checklist.1.note': '',
      }),
    )

    expect(rows).toEqual([
      { key: 'durableMoat', label: 'Durable moat', checked: true, note: 'Evidence.' },
      { key: 'highRoic', label: 'High ROIC', checked: false, note: null },
    ])
  })

  it('closes the gap a removed row leaves in the posted indices', () => {
    const rows = checklistRowsOf(
      form({
        'checklist.0.label': 'First',
        'checklist.4.label': 'Fifth',
      }),
    )

    expect(rows.map((row) => row.label)).toEqual(['First', 'Fifth'])
  })

  it('derives a key for a row typed in by hand, without repeating one', () => {
    const rows = checklistRowsOf(
      form({
        'checklist.0.label': 'Durable moat',
        'checklist.1.label': 'Durable moat',
      }),
    )

    expect(rows.map((row) => row.key)).toEqual(['durableMoat', 'durableMoat2'])
  })

  it('separates two rows posted under the same explicit key', () => {
    const rows = checklistRowsOf(
      form({
        'checklist.0.key': 'moat',
        'checklist.0.label': 'Durable moat',
        'checklist.1.key': 'moat',
        'checklist.1.label': 'Moat, restated',
      }),
    )

    expect(rows.map((row) => row.key)).toEqual(['moat', 'moat2'])
  })
})

describe('checklistDraft and checklistSeeds', () => {
  it('round-trips the rows through the draft the form re-renders from', () => {
    expect(checklistSeeds(checklistDraft(answered))).toEqual([
      {
        rowKey: 'row-0',
        key: 'durableMoat',
        label: 'Durable moat',
        checked: true,
        note: 'Only credible supplier.',
      },
      { rowKey: 'row-1', key: 'highRoic', label: 'High ROIC', checked: false, note: '' },
      {
        rowKey: 'row-2',
        key: 'ownIdea',
        label: 'A row I wrote myself',
        checked: true,
        note: 'Mine.',
      },
    ])
  })

  it('seeds nothing from a draft that carries no checklist at all', () => {
    expect(checklistSeeds({ company: 'ASML Holding' })).toEqual([])
  })
})
