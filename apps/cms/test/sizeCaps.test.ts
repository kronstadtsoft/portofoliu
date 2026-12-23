import type { Field, FlattenedField } from 'payload'
import { describe, expect, it } from 'vitest'
import { Research } from '../src/collections/Research'
import { Snapshots } from '../src/collections/Snapshots'
import {
  capDocumentBytes,
  MAX_ARRAY_TEXT_LENGTH,
  MAX_DOCUMENT_BYTES,
  MAX_JSON_BYTES,
  MAX_RICH_TEXT_BYTES,
  MAX_SNAPSHOT_BREAKDOWN_BYTES,
  maxJsonBytes,
  maxRichTextBytes,
  serializedBytes,
} from '../src/fields/sizeCaps'
import { MAX_VERSIONS_PER_DOC } from '../src/fields/versions'
import { registeredCollections } from './fakes/payloadConfig'

const COLLECTIONS = await registeredCollections()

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

  it('is on every rich-text field of every registered collection', async () => {
    const richText = (fields: readonly FlattenedField[]): FlattenedField[] =>
      fields.flatMap((field) => {
        if (field.type === 'richText') {
          return [field]
        }
        return 'flattenedFields' in field ? richText(field.flattenedFields) : []
      })
    const found = COLLECTIONS.flatMap(({ flattenedFields, slug }) =>
      richText(flattenedFields).map((field) => ({ field, path: `${slug}.${field.name}` })),
    )
    const huge = paragraph('x'.repeat(MAX_RICH_TEXT_BYTES))

    expect(found.map(({ path }) => path)).toEqual(
      expect.arrayContaining([
        'research.thesis',
        'research.bullCase',
        'research.bearCase',
        'policies.body',
      ]),
    )
    for (const { field, path } of found) {
      const { validate } = field as unknown as {
        validate: (value: unknown, given: unknown) => unknown
      }
      expect(await validate(huge, options), path).toMatch(/at most 64 KB/)
    }
  })
})

describe('the snapshot breakdown cap', () => {
  it('keeps other JSON fields capped at 64 KB by default', async () => {
    const huge = { rows: 'y'.repeat(MAX_JSON_BYTES) }

    expect(await maxJsonBytes()(huge as never, options)).toMatch(/at most 64 KB/)
    expect(await maxJsonBytes()({ stock: 1000, cash: 20 } as never, options)).toBe(true)
  })

  it('accepts a 300-holding snapshot breakdown (~140 KB) and refuses one over 256 KB', async () => {
    const validate = named(Snapshots.fields, 'breakdown')['validate'] as (
      value: unknown,
      opts: unknown,
    ) => Promise<string | true> | string | true

    expect(typeof validate).toBe('function')

    const holdings = Array.from({ length: 300 }, (_, index) => ({
      id: index + 1,
      name: `Example Holding Company Number ${String(index + 1).padStart(3, '0')}`,
      symbol: `SYM${String(index + 1).padStart(3, '0')}.US`,
      kind: 'stock',
      valuation: 'price-feed',
      quantity: 125.5,
      unitMultiplier: 1,
      price: 245.67,
      currency: 'USD',
      valueInBase: 28_432.19,
      fxRate: 0.9234,
      priceAt: '2026-12-18T16:00:00.000Z',
      checkedAt: '2026-12-18T16:05:00.000Z',
      fxAt: '2026-12-18T15:00:00.000Z',
      source: 'yahoo',
      account: 'Interactive Brokers Margin Account (EU)',
      notes: 'Long-term core equity position held inside primary European brokerage account.',
    }))
    const payload = { byKind: { stock: 8_529_657 }, holdings }
    const bytes = serializedBytes(payload)

    expect(bytes).toBeGreaterThan(135 * 1024)
    expect(bytes).toBeLessThan(MAX_SNAPSHOT_BREAKDOWN_BYTES)
    expect(await validate(payload, options)).toBe(true)
    expect(await maxJsonBytes()(payload as never, options)).toMatch(/at most 64 KB/)

    const oversized = { rows: 'z'.repeat(MAX_SNAPSHOT_BREAKDOWN_BYTES) }
    expect(await validate(oversized, options)).toMatch(/at most 256 KB/)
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
    const versioned = COLLECTIONS.filter(({ versions }) => versions)

    expect(versioned.length).toBeGreaterThanOrEqual(3)
    for (const { slug, versions } of versioned) {
      expect(versions, slug).toMatchObject({ maxPerDoc: MAX_VERSIONS_PER_DOC })
    }
    expect(MAX_VERSIONS_PER_DOC).toBe(20)
  })
})
