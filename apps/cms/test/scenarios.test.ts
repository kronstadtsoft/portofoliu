import type { PayloadRequest } from 'payload'
import { beforeValidateTraverseFields } from 'payload'
import { describe, expect, it } from 'vitest'
import { Research } from '../src/collections/Research'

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

const scenariosField = Research.fields.find(
  (field) => 'name' in field && field.name === 'scenarios',
) as unknown as { validate?: unknown; fields: readonly Record<string, unknown>[] }

describe('the scenario probabilities', () => {
  it('are not required to sum to 100: the note reports and normalises the sum instead', () => {
    expect(scenariosField.validate).toBeUndefined()
  })

  it('are each bounded to 0..100', () => {
    const probability = scenariosField.fields.find((field) => field['name'] === 'probabilityPct')
    expect(probability?.['min']).toBe(0)
    expect(probability?.['max']).toBe(100)
  })
})

describe('partial saves that leave scenarios alone', () => {
  it('still validate through the field pipeline', async () => {
    await expect(validateNote({ company: 'ASML' }, {})).resolves.toBeUndefined()
  })
})
