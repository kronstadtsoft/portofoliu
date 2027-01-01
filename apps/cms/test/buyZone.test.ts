import type { PayloadRequest, ValidationFieldError } from 'payload'
import { beforeChangeTraverseFields, beforeValidateTraverseFields } from 'payload'
import { describe, expect, it } from 'vitest'
import { Research } from '../src/collections/Research'
import { buyZoneField } from '../src/fields/buyZone'
import { dropSpentReason, stampBuyZone } from '../src/hooks/buyZone'

type HookArgs = Parameters<typeof stampBuyZone>[0]

interface Save {
  readonly data: Record<string, unknown>
  readonly originalDoc?: Record<string, unknown>
}

const zoneAfter = ({ data, originalDoc }: Save): Record<string, unknown> => {
  const result = stampBuyZone({
    data,
    operation: originalDoc === undefined ? 'create' : 'update',
    originalDoc,
  } as unknown as HookArgs) as Record<string, unknown>

  return result['buyZone'] as Record<string, unknown>
}

const zone = (over: Record<string, unknown> = {}) => ({
  low: 100,
  high: 120,
  currency: 'EUR',
  ...over,
})

const priced = (valuePerShare: number) => ({ intrinsicValue: { valuePerShare, currency: 'EUR' } })

describe('stampBuyZone', () => {
  it('stamps the live point valuation when a zone is first written', () => {
    expect(zoneAfter({ data: { ...priced(150), buyZone: zone() } })).toMatchObject({
      derivedFromValue: { value: 150, basis: 'point' },
      stale: false,
    })
  })

  it('falls back to the scenario expected value when there is no point estimate', () => {
    const scenarios = [
      { name: 'Bear', valuePerShare: 100, probabilityPct: 50 },
      { name: 'Bull', valuePerShare: 200, probabilityPct: 50 },
    ]

    expect(zoneAfter({ data: { scenarios, buyZone: zone() } })).toMatchObject({
      derivedFromValue: { value: 150, basis: 'ev' },
    })
  })

  it('goes stale when the valuation moves under a zone that did not', () => {
    const after = zoneAfter({
      data: priced(180),
      originalDoc: {
        ...priced(150),
        buyZone: zone({ derivedFromValue: { value: 150, basis: 'point' }, stale: false }),
      },
    })

    expect(after).toMatchObject({ stale: true, derivedFromValue: { value: 150 } })
  })

  it('re-stamps and clears stale when the edges are rewritten', () => {
    const after = zoneAfter({
      data: { buyZone: zone({ low: 110 }) },
      originalDoc: {
        ...priced(180),
        buyZone: zone({ derivedFromValue: { value: 150, basis: 'point' }, stale: true }),
      },
    })

    expect(after).toMatchObject({ stale: false, derivedFromValue: { value: 180, basis: 'point' } })
  })

  it('re-stamps when only the currency is rewritten', () => {
    const after = zoneAfter({
      data: { buyZone: zone({ currency: 'USD' }) },
      originalDoc: {
        ...priced(180),
        buyZone: zone({ derivedFromValue: { value: 150, basis: 'point' }, stale: true }),
      },
    })

    expect(after).toMatchObject({ stale: false, derivedFromValue: { value: 180 } })
  })

  it('leaves a note with no zone carrying nothing to review', () => {
    expect(zoneAfter({ data: { ...priced(150), buyZone: { currency: 'EUR' } } })).toMatchObject({
      derivedFromValue: { value: null, basis: null },
      stale: false,
    })
  })

  it('never hands Payload a null group, which it cannot traverse and answers 500 to', () => {
    const saves: readonly Save[] = [
      { data: { company: 'Bare note' } },
      { data: { company: 'Empty zone', buyZone: {} } },
      { data: { ...priced(150), buyZone: { currency: 'EUR' } } },
      { data: { buyZone: zone() } },
      { data: { intrinsicValue: { valuePerShare: null }, scenarios: [], buyZone: zone() } },
      { data: { buyZone: zone({ low: null, high: null }) }, originalDoc: { buyZone: zone() } },
    ]

    for (const save of saves) {
      const stamp = zoneAfter(save)['derivedFromValue']
      expect(stamp, 'a null stamp reaches the database as an untraversable group').not.toBeNull()
      expect(typeof stamp).toBe('object')
    }
  })

  it('goes stale when the valuation the zone rested on is removed', () => {
    const after = zoneAfter({
      data: { intrinsicValue: { valuePerShare: null }, scenarios: [] },
      originalDoc: {
        ...priced(150),
        buyZone: zone({ derivedFromValue: { value: 150, basis: 'point' }, stale: false }),
      },
    })

    expect(after).toMatchObject({ stale: true })
  })

  it('stays put when a save touches neither the zone nor the valuation', () => {
    const after = zoneAfter({
      data: { company: 'ASML' },
      originalDoc: {
        ...priced(150),
        buyZone: zone({ derivedFromValue: { value: 150, basis: 'point' }, stale: false }),
      },
    })

    expect(after).toMatchObject({ stale: false, derivedFromValue: { value: 150 } })
  })
})

interface MemberSave {
  readonly data: Record<string, unknown>
  readonly doc: Record<string, unknown>
}

const MEMBER = { id: 2, role: 'member', status: 'active' }

const req = {
  context: {},
  payload: { config: { localization: false }, logger: { error: () => undefined } },
  user: MEMBER,
} as unknown as PayloadRequest

const ZONE_FIELDS = [buyZoneField()]

const ROOT = { parentIndexPath: '', parentPath: '', parentSchemaPath: '' }

const validateFields = async ({ data, doc }: MemberSave): Promise<Record<string, unknown>> => {
  await beforeValidateTraverseFields({
    ...ROOT,
    collection: null,
    context: {},
    data,
    doc,
    fields: ZONE_FIELDS,
    global: null,
    id: 1,
    operation: 'update',
    overrideAccess: false,
    req,
    siblingData: data,
    siblingDoc: doc,
  })

  return data
}

const changeFields = async ({ data, doc }: MemberSave): Promise<Record<string, unknown>> => {
  const stamped = stampBuyZone({
    data,
    operation: 'update',
    originalDoc: doc,
  } as unknown as HookArgs) as Record<string, unknown>
  const errors: ValidationFieldError[] = []

  await beforeChangeTraverseFields({
    ...ROOT,
    collection: null,
    context: {},
    data: stamped,
    doc,
    docWithLocales: doc,
    errors,
    fieldLabelPath: '',
    fields: ZONE_FIELDS,
    global: null,
    id: 1,
    mergeLocaleActions: [],
    operation: 'update',
    overrideAccess: false,
    req,
    siblingData: stamped,
    siblingDoc: doc,
    siblingDocWithLocales: doc,
  })

  if (errors.length > 0) {
    throw new Error(errors.map((error) => error.message).join(' | '))
  }

  return stamped['buyZone'] as Record<string, unknown>
}

const savedZone = async (save: MemberSave): Promise<Record<string, unknown>> =>
  await changeFields({ data: await validateFields(save), doc: save.doc })

const storedNote = (valuePerShare: number, over: Record<string, unknown> = {}) => ({
  ...priced(valuePerShare),
  buyZone: zone({
    derivedFromValue: { value: 150, basis: 'point' },
    stale: false,
    ...over,
  }),
})

describe('a member save run through Payload’s own field pipeline', () => {
  it('drops the stale flag a member sends, because field access is enforced during the beforeValidate traversal', async () => {
    const data = await validateFields({
      data: { buyZone: zone({ stale: true }) },
      doc: storedNote(150),
    })

    expect((data['buyZone'] as Record<string, unknown>)['stale']).toBe(false)
  })

  it('still lets stampBuyZone raise stale afterwards, since collection beforeChange hooks run after that traversal', async () => {
    const saved = await savedZone({
      data: { ...priced(180), buyZone: zone({ stale: false }) },
      doc: storedNote(150),
    })

    expect(saved['stale']).toBe(true)
  })

  it('lets stampBuyZone clear stale again when the edges are rewritten, so the flag is hook-written in both directions', async () => {
    const saved = await savedZone({
      data: { buyZone: zone({ low: 110 }) },
      doc: storedNote(180, { stale: true }),
    })

    expect(saved['stale']).toBe(false)
    expect(saved['derivedFromValue']).toMatchObject({ value: 180, basis: 'point' })
  })
})

describe('the buyZone field', () => {
  const buyZone = Research.fields.find(
    (field) => 'name' in field && field.name === 'buyZone',
  ) as unknown as {
    validate: (value: unknown) => string | true
    fields: readonly { name?: string; access?: unknown }[]
  }

  it('refuses a range with no currency to compare a quote against', () => {
    expect(buyZone.validate({ low: 100, high: 120 })).toContain('needs a currency')
  })

  it('refuses a low edge above the high edge', () => {
    expect(buyZone.validate({ low: 130, high: 120, currency: 'EUR' })).toContain('must not sit')
  })

  it('accepts a well-formed zone, and an absent one', () => {
    expect(buyZone.validate({ low: 100, high: 120, currency: 'EUR' })).toBe(true)
    expect(buyZone.validate(undefined)).toBe(true)
  })

  it('lets no client write the stale flag', () => {
    const stale = buyZone.fields.find((field) => field.name === 'stale')
    const access = stale?.access as Record<'create' | 'update', () => boolean>

    expect(access.create()).toBe(false)
    expect(access.update()).toBe(false)
  })
})

describe('dropSpentReason', () => {
  const original = { ...priced(100), revisionReason: 'Margins held' }
  const reasonAfter = (sent: Record<string, unknown>) =>
    (
      dropSpentReason({
        // Payload completes the data from the stored note before the hook runs.
        data: { ...original, ...sent },
        operation: 'update',
        originalDoc: original,
        req: { data: sent },
      } as unknown as HookArgs) as Record<string, unknown>
    )['revisionReason']

  it('clears the last reason when the value moves without one', () => {
    expect(reasonAfter(priced(120))).toBeNull()
    expect(reasonAfter({ intrinsicValue: { valuePerShare: 100, currency: 'USD' } })).toBeNull()
  })

  it('keeps a reason that was sent, and one whose value stands', () => {
    expect(reasonAfter({ ...priced(120), revisionReason: 'Margins held' })).toBe('Margins held')
    expect(reasonAfter({ status: 'owned' })).toBe('Margins held')
  })
})
