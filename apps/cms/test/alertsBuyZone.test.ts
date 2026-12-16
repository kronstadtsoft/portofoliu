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

const zoned = note(1, { buyZone: { low: 100, high: 120, currency: 'EUR' } })
const zoneless = note(2, { buyZone: { currency: 'EUR' } })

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
