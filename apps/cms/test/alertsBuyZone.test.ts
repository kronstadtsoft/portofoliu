import type { CollectionBeforeValidateHook } from 'payload'
import { describe, expect, it } from 'vitest'
import { Alerts } from '../src/collections/Alerts'
import { createFakePayload, type FakePayload, type OwnedRow } from './fakes/payload'

const member = { id: 2, role: 'member', status: 'active' } as const

const validators = Alerts.hooks?.beforeValidate as readonly CollectionBeforeValidateHook[]

const validate = async (
  payload: FakePayload,
  data: Record<string, unknown>,
  originalDoc?: Record<string, unknown>,
) => {
  for (const hook of validators) {
    await hook({
      data,
      operation: originalDoc === undefined ? 'create' : 'update',
      originalDoc,
      req: payload.req,
    } as unknown as Parameters<CollectionBeforeValidateHook>[0])
  }
}

const refusal = async (
  payload: FakePayload,
  data: Record<string, unknown>,
  originalDoc?: Record<string, unknown>,
): Promise<string> => {
  try {
    await validate(payload, data, originalDoc)
  } catch (error) {
    const errors = (error as { data?: { errors?: readonly { message?: string }[] } }).data?.errors

    return errors?.[0]?.message ?? String(error)
  }

  return ''
}

const note = (id: number, over: Record<string, unknown> = {}): OwnedRow => ({
  id,
  owner: member.id,
  ...over,
})

const zoned = note(1, {
  collection: 'research',
  quoteSymbol: 'ASML.AS',
  buyZone: { low: 100, high: 120, currency: 'EUR' },
})
const zoneless = note(2, {
  collection: 'research',
  quoteSymbol: 'ASML.AS',
  buyZone: { currency: 'EUR' },
})
const quoteless = note(3, {
  collection: 'research',
  quoteSymbol: null,
  buyZone: { low: 100, high: 120, currency: 'EUR' },
})

const holding = (id: number, over: Record<string, unknown> = {}): OwnedRow => ({
  id,
  owner: member.id,
  collection: 'holdings',
  valuation: 'price-feed',
  lifecycle: 'active',
  symbol: 'AAPL',
  closedAt: null,
  ...over,
})

describe('the buy-zone alert subject', () => {
  it('refuses an enters-buy-zone alert on a note with no buy zone', async () => {
    const payload = createFakePayload([zoneless], member)
    const message = await refusal(payload, { rule: 'enters-buy-zone', research: 2 })

    expect(message).toContain('no buy zone')
    expect(message).toContain('at least one edge')
  })

  it('refuses an enters-buy-zone alert on a holding, which carries no zone', async () => {
    const payload = createFakePayload([], member)
    const message = await refusal(payload, { rule: 'enters-buy-zone', holding: 4 })

    expect(message).toBe(
      'The buy-zone rule reads the zone written on a research note, and a holding has none. ' +
        'Point it at the research note, or pick a price rule for the holding.',
    )
  })

  it('accepts a crossing alert on a holding', async () => {
    const payload = createFakePayload([], member)
    const message = await refusal(payload, {
      rule: 'crosses-above',
      threshold: 100,
      currency: 'EUR',
      holding: 4,
    })

    expect(message).toBe('')
  })

  it('accepts an enters-buy-zone alert on a note that has a buy zone', async () => {
    const payload = createFakePayload([zoned], member)
    const message = await refusal(payload, { rule: 'enters-buy-zone', research: 1 })

    expect(message).toBe('')
  })

  it('refuses an update that points an alert at a note with no buy zone', async () => {
    const payload = createFakePayload([zoned, zoneless], member)
    const original = { rule: 'enters-buy-zone', research: 1 }
    const message = await refusal(payload, { research: 2 }, original)

    expect(message).toContain('no buy zone')
  })

  it('looks the note up owner-scoped, with owner and research both pinned', async () => {
    const payload = createFakePayload([zoned], member)
    const message = await refusal(payload, { rule: 'enters-buy-zone', research: 1 })
    const researchCall = payload.calls.find(
      (call) => call.collection === 'research' && call.overrideAccess === true,
    )
    const where = researchCall?.where as
      | { and?: readonly { owner?: { equals?: number }; id?: { equals?: number } }[] }
      | undefined

    expect(message).toBe('')
    expect(researchCall).toBeDefined()
    expect(where?.and).toContainEqual({ owner: { equals: member.id } })
    expect(where?.and).toContainEqual({ id: { equals: 1 } })
  })
})

describe('alert target eligibility validation', () => {
  it('blocks creating an active alert on a manual holding', async () => {
    const manual = holding(10, { valuation: 'manual', symbol: null })
    const payload = createFakePayload([manual], member)
    const message = await refusal(payload, {
      rule: 'crosses-above',
      threshold: 100,
      currency: 'EUR',
      holding: 10,
    })

    expect(message).toContain('price-feed holdings')
  })

  it('blocks creating an active alert on a closed price-feed holding', async () => {
    const closed = holding(11, { closedAt: '2026-06-01T00:00:00.000Z' })
    const payload = createFakePayload([closed], member)
    const message = await refusal(payload, {
      rule: 'crosses-above',
      threshold: 100,
      currency: 'USD',
      holding: 11,
    })

    expect(message).toContain('closed')
  })

  it('blocks creating an active alert on a delisted price-feed holding', async () => {
    const delisted = holding(12, { lifecycle: 'delisted' })
    const payload = createFakePayload([delisted], member)
    const message = await refusal(payload, {
      rule: 'crosses-below',
      threshold: 50,
      currency: 'USD',
      holding: 12,
    })

    expect(message).toContain('delisted')
  })

  it('blocks creating an active alert on a price-feed holding with no symbol', async () => {
    const symbolless = holding(13, { symbol: '   ' })
    const payload = createFakePayload([symbolless], member)
    const message = await refusal(payload, {
      rule: 'day-move-exceeds-pct',
      threshold: 5,
      holding: 13,
    })

    expect(message).toContain('no price-feed symbol')
  })

  it('accepts creating an active alert on an open active or suspended price-feed holding', async () => {
    const activeHolding = holding(14)
    const suspendedHolding = holding(15, { lifecycle: 'suspended' })
    const payload = createFakePayload([activeHolding, suspendedHolding], member)

    expect(
      await refusal(payload, {
        rule: 'crosses-above',
        threshold: 200,
        currency: 'USD',
        holding: 14,
      }),
    ).toBe('')
    expect(
      await refusal(payload, {
        rule: 'crosses-below',
        threshold: 150,
        currency: 'USD',
        holding: 15,
      }),
    ).toBe('')
  })

  it('blocks creating an active alert on a research note without quoteSymbol', async () => {
    const blankSymbol = note(4, { collection: 'research', quoteSymbol: '   ' })
    const payload = createFakePayload([quoteless, blankSymbol], member)

    expect(await refusal(payload, { rule: 'enters-buy-zone', research: 3 })).toContain(
      'no quote symbol',
    )
    expect(
      await refusal(payload, {
        rule: 'crosses-above',
        threshold: 100,
        currency: 'EUR',
        research: 4,
      }),
    ).toContain('no quote symbol')
  })

  it('allows pausing (active: false) an existing alert even after its holding became delisted or closed', async () => {
    const delisted = holding(20, { lifecycle: 'delisted' })
    const closed = holding(21, { closedAt: '2026-06-01T00:00:00.000Z' })
    const payload = createFakePayload([delisted, closed, quoteless], member)

    expect(
      await refusal(
        payload,
        { active: false },
        { rule: 'crosses-below', threshold: 50, currency: 'USD', holding: 20, active: true },
      ),
    ).toBe('')
    expect(
      await refusal(
        payload,
        { active: false },
        { rule: 'crosses-above', threshold: 100, currency: 'USD', holding: 21, active: true },
      ),
    ).toBe('')
    expect(
      await refusal(
        payload,
        { active: false },
        { rule: 'enters-buy-zone', research: 3, active: true },
      ),
    ).toBe('')
  })

  it('blocks re-activating (active: true) a paused alert on a delisted holding or quoteless note', async () => {
    const delisted = holding(22, { lifecycle: 'delisted' })
    const payload = createFakePayload([delisted, quoteless], member)

    expect(
      await refusal(
        payload,
        { active: true },
        { rule: 'crosses-below', threshold: 50, currency: 'USD', holding: 22, active: false },
      ),
    ).toContain('delisted')
    expect(
      await refusal(
        payload,
        { active: true },
        { rule: 'enters-buy-zone', research: 3, active: false },
      ),
    ).toContain('no quote symbol')
  })
})
