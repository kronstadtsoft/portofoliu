import { describe, expect, it } from 'vitest'
import {
  readTemplate,
  readTemplateItems,
  templateBody,
  templateDraft,
  templateItemRowsOf,
  templateItemSeeds,
} from '../app/lib/checklist-templates'

const form = (fields: Record<string, string>): FormData => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) {
    data.set(name, value)
  }
  return data
}

describe('readTemplateItems', () => {
  it('keeps the labelled rows and drops what has no label', () => {
    expect(
      readTemplateItems([
        { key: 'durableMoat', label: 'Durable moat', hint: 'What stops a rival?' },
        { key: 'orphan' },
        42,
      ]),
    ).toEqual([{ key: 'durableMoat', label: 'Durable moat', hint: 'What stops a rival?' }])
  })
})

describe('readTemplate', () => {
  it('shapes a template document, items and all', () => {
    expect(
      readTemplate({
        id: 7,
        name: 'Quality compounder',
        description: 'The tests worth asking.',
        items: [{ key: 'durableMoat', label: 'Durable moat' }],
      }),
    ).toEqual({
      id: 7,
      name: 'Quality compounder',
      description: 'The tests worth asking.',
      items: [{ key: 'durableMoat', label: 'Durable moat', hint: null }],
      updatedAt: null,
    })
  })

  it('refuses a document with no id, which is not a row we can link to', () => {
    expect(readTemplate({ name: 'Nameless' })).toBeNull()
  })
})

describe('templateItemRowsOf', () => {
  it('reads the posted rows in order', () => {
    expect(
      templateItemRowsOf(
        form({
          'items.0.label': 'Durable moat',
          'items.0.key': 'durableMoat',
          'items.0.hint': 'What stops a rival?',
          'items.1.label': 'High ROIC',
        }),
      ),
    ).toEqual([
      { key: 'durableMoat', label: 'Durable moat', hint: 'What stops a rival?' },
      { key: 'highRoic', label: 'High ROIC', hint: null },
    ])
  })

  it('closes the gap a removed row leaves in the posted indices', () => {
    expect(
      templateItemRowsOf(form({ 'items.0.label': 'First', 'items.3.label': 'Fourth' })).map(
        (row) => row.label,
      ),
    ).toEqual(['First', 'Fourth'])
  })

  it('keeps a hand-written key rather than deriving over it', () => {
    expect(
      templateItemRowsOf(
        form({ 'items.0.label': 'Renamed entirely', 'items.0.key': 'durableMoat' }),
      )[0],
    ).toEqual({ key: 'durableMoat', label: 'Renamed entirely', hint: null })
  })

  it('numbers a derived key that collides with one already used', () => {
    expect(
      templateItemRowsOf(
        form({ 'items.0.label': 'Durable moat', 'items.1.label': 'Durable moat' }),
      ).map((row) => row.key),
    ).toEqual(['durableMoat', 'durableMoat2'])
  })

  it('refuses to repeat a key typed by hand, so two items never weld together', () => {
    expect(
      templateItemRowsOf(
        form({
          'items.0.key': 'moat',
          'items.0.label': 'Durable moat',
          'items.1.key': 'moat',
          'items.1.label': 'Moat, restated',
        }),
      ).map((row) => row.key),
    ).toEqual(['moat', 'moat2'])
  })
})

describe('templateBody', () => {
  it('builds the document the CMS is asked to write', () => {
    expect(
      templateBody(
        form({
          name: 'Quality compounder',
          description: '',
          'items.0.label': 'Durable moat',
        }),
      ),
    ).toEqual({
      name: 'Quality compounder',
      description: null,
      items: [{ key: 'durableMoat', label: 'Durable moat', hint: null }],
    })
  })
})

describe('templateItemSeeds', () => {
  const template = {
    id: 1,
    name: 'Quality compounder',
    description: null,
    items: [
      { key: 'durableMoat', label: 'Durable moat', hint: null },
      { key: 'highRoic', label: 'High ROIC', hint: 'Above 20% through a cycle.' },
    ],
    updatedAt: '2026-12-17T09:00:00.000Z',
  }

  it('round-trips a saved template through the draft the form re-renders from', () => {
    expect(templateItemSeeds(templateDraft(template))).toEqual([
      {
        rowKey: 'row-0',
        key: 'durableMoat',
        label: 'Durable moat',
        hint: '',
        errorPrefix: 'items.0',
      },
      {
        rowKey: 'row-1',
        key: 'highRoic',
        label: 'High ROIC',
        hint: 'Above 20% through a cycle.',
        errorPrefix: 'items.1',
      },
    ])
  })

  it('numbers the error prefixes by what was posted, not by the row index', () => {
    const seeds = templateItemSeeds({
      'items.0.key': '',
      'items.0.label': '',
      'items.0.hint': '',
      'items.1.key': '',
      'items.1.label': 'High ROIC',
      'items.1.hint': '',
    })

    expect(seeds.map((seed) => seed.errorPrefix)).toEqual([null, 'items.0'])
  })

  it('seeds nothing from a draft that carries no items', () => {
    expect(templateItemSeeds({ name: 'Quality compounder' })).toEqual([])
  })
})
