import type { PayloadRequest } from 'payload'
import { beforeValidateTraverseFields } from 'payload'
import { describe, expect, it } from 'vitest'
import { Research, sumTo100 } from '../src/collections/Research'

const MEMBER = { id: 2, role: 'member', status: 'active' }

const req = {
  context: {},
  payload: { config: { localization: false }, logger: { error: () => undefined } },
  user: MEMBER,
} as unknown as PayloadRequest

const ROOT = { parentIndexPath: '', parentPath: '', parentSchemaPath: '' }

const SCENARIO_FIELDS = [
  Research.fields.find((field) => 'name' in field && field.name === 'scenarios'),
] as unknown as Parameters<typeof beforeValidateTraverseFields>[0]['fields']

const validateNote = async (
  data: Record<string, unknown>,
  doc: Record<string, unknown>,
): Promise<void> => {
  await beforeValidateTraverseFields({
    ...ROOT,
    collection: null,
    context: {},
    data,
    doc,
    fields: SCENARIO_FIELDS,
    global: null,
    id: 1,
    operation: 'update',
    overrideAccess: false,
    req,
    siblingData: data,
    siblingDoc: doc,
  })
}

const row = (probabilityPct: number | null) => ({ name: 's', probabilityPct })

describe('the scenario probability sum', () => {
  it('refuses a distribution that sums to 30', () => {
    expect(sumTo100([row(30)])).toContain('30')
  })

  it('refuses a distribution that sums to 200', () => {
    expect(sumTo100([row(100), row(100)])).toContain('200')
  })

  it('accepts a distribution that sums to 100', () => {
    expect(sumTo100([row(50), row(50)])).toBe(true)
  })

  it('accepts a distribution inside the 0.5 tolerance', () => {
    expect(sumTo100([row(49.9), row(49.9)])).toBe(true)
  })

  it('treats a note with no scenarios as untouched', () => {
    expect(sumTo100([])).toBe(true)
    expect(sumTo100(undefined)).toBe(true)
  })

  it('refuses all-zero probabilities, since sum 0 is outside tolerance', () => {
    expect(sumTo100([row(0), row(0)])).toContain('0')
  })

  it('states the sum rounded to two decimals, not a raw float', () => {
    expect(sumTo100([row(33.3), row(33.3), row(3.7)])).toContain('sum to 70.3%')
  })
})

describe('the scenarios field wires the sum check', () => {
  const scenarios = Research.fields.find(
    (field) => 'name' in field && field.name === 'scenarios',
  ) as unknown as { validate?: (value: unknown) => string | true }

  it('is enforced by the field validate', () => {
    expect(scenarios.validate?.([row(30)])).toContain('30')
    expect(scenarios.validate?.([row(100)])).toBe(true)
  })
})

describe('partial saves that leave scenarios alone', () => {
  it('still validate through the field pipeline', async () => {
    await expect(validateNote({ company: 'ASML' }, {})).resolves.toBeUndefined()
  })
})
