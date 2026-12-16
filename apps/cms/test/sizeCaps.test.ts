import type { Field } from 'payload'
import { describe, expect, it } from 'vitest'
import { Holdings } from '../src/collections/Holdings'
import { Policies } from '../src/collections/Policies'
import { Research } from '../src/collections/Research'
import { Snapshots } from '../src/collections/Snapshots'
import {
  capDocumentBytes,
  MAX_ARRAY_TEXT_LENGTH,
  MAX_DOCUMENT_BYTES,
  MAX_JSON_BYTES,
  MAX_RICH_TEXT_BYTES,
  maxJsonBytes,
  maxRichTextBytes,
  serializedBytes,
} from '../src/fields/sizeCaps'
import { MAX_VERSIONS_PER_DOC } from '../src/fields/versions'

const named = (fields: readonly Field[], name: string): Record<string, unknown> =>
  fields.find((field) => (field as { name?: string }).name === name) as Record<string, unknown>

const paragraph = (text: string) => ({
  root: {
    type: 'root',
    children: [{ type: 'paragraph', children: [{ type: 'text', text, version: 1 }], version: 1 }],
    direction: null,
    format: '',
    indent: 0,
    version: 1,
  },
})

const options = {
  editor: { validate: () => true },
  jsonError: undefined,
  req: { t: (key: string) => key },
  required: false,
} as never

describe('the rich-text cap', () => {
  it('passes ordinary text on to the editor own validation', async () => {
    expect(await maxRichTextBytes()(paragraph('A fine thesis.'), options)).toBe(true)
  })

  it('refuses a body larger than 64 KB serialised', async () => {
    const huge = paragraph('x'.repeat(MAX_RICH_TEXT_BYTES))

    expect(serializedBytes(huge)).toBeGreaterThan(MAX_RICH_TEXT_BYTES)
    expect(await maxRichTextBytes()(huge, options)).toMatch(/at most 64 KB/)
  })

  it('counts bytes, not characters, so multi-byte text cannot slip past', async () => {
    const wide = paragraph('ă'.repeat(MAX_RICH_TEXT_BYTES / 2 + 10))

    expect(await maxRichTextBytes()(wide, options)).toMatch(/at most 64 KB/)
  })

  it('is on every rich-text field', () => {
    for (const [collection, name] of [
      [Research, 'thesis'],
      [Research, 'bullCase'],
      [Research, 'bearCase'],
      [Policies, 'body'],
    ] as const) {
      const field = named(collection.fields, name)
      expect(field['type'], name).toBe('richText')
      expect(typeof field['validate'], name).toBe('function')
    }
  })
})

describe('the snapshot breakdown cap', () => {
  it('refuses a breakdown larger than 64 KB', async () => {
    const huge = { rows: 'y'.repeat(MAX_JSON_BYTES) }

    expect(await maxJsonBytes()(huge as never, options)).toMatch(/at most 64 KB/)
  })

  it('accepts an ordinary breakdown', async () => {
    expect(await maxJsonBytes()({ stock: 1000, cash: 20 } as never, options)).toBe(true)
  })

  it('is on snapshots.breakdown', () => {
    expect(typeof named(Snapshots.fields, 'breakdown')['validate']).toBe('function')
  })
})

describe('rows and versions a single document may hold', () => {
  it('caps the research update log, scenarios, array text lengths and total document bytes', () => {
    expect(named(Research.fields, 'updates')['maxRows']).toBe(100)
    expect(named(Research.fields, 'scenarios')['maxRows']).toBeLessThanOrEqual(20)

    const updatesFields = named(Research.fields, 'updates')['fields'] as Field[]
    const checklistFields = named(Research.fields, 'checklistItems')['fields'] as Field[]
    const scenarioFields = named(Research.fields, 'scenarios')['fields'] as Field[]
    expect(named(updatesFields, 'note')['maxLength']).toBe(MAX_ARRAY_TEXT_LENGTH)
    expect(named(checklistFields, 'note')['maxLength']).toBe(MAX_ARRAY_TEXT_LENGTH)
    expect(named(scenarioFields, 'note')['maxLength']).toBe(MAX_ARRAY_TEXT_LENGTH)

    const cap = capDocumentBytes()
    const oversized = { updates: Array.from({ length: 100 }, () => ({ note: 'x'.repeat(3000) })) }
    expect(serializedBytes(oversized)).toBeGreaterThan(MAX_DOCUMENT_BYTES)
    expect(() => cap({ data: oversized } as never)).toThrow(/at most 256 KB/)
  })

  it('keeps at most twenty versions of each versioned document', () => {
    for (const collection of [Holdings, Policies, Research]) {
      expect(collection.versions, collection.slug).toEqual({ maxPerDoc: MAX_VERSIONS_PER_DOC })
    }
    expect(MAX_VERSIONS_PER_DOC).toBe(20)
  })
})
