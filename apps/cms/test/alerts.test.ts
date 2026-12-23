import type { Access, FieldAccess } from 'payload'
import { describe, expect, it } from 'vitest'
import { AlertEvents } from '../src/collections/AlertEvents'
import { Alerts } from '../src/collections/Alerts'
import type { User } from '../src/payload-types'
import { beforeValidate } from './fakes/chain'
import { createFakePayload } from './fakes/payload'
import { messageOf } from './fakes/symbolCheck'

type Actor = Pick<User, 'id' | 'role' | 'status'> | null

const member = { id: 2, role: 'member', status: 'active' } as Actor

const suspended = { id: 3, role: 'member', status: 'suspended' } as Actor

const agent = { id: 4, role: 'agent', status: 'active' } as Actor

const owner = { id: 1, role: 'owner', status: 'active' } as Actor

const asks = (rule: Access | undefined, user: Actor) =>
  rule?.({ req: { user } } as unknown as Parameters<Access>[0])

const fieldAsks = (rule: FieldAccess | undefined, user: Actor) =>
  rule?.({ req: { user } } as unknown as Parameters<FieldAccess>[0])

const fieldOf = (collection: typeof Alerts, name: string) =>
  collection.fields.find((field) => 'name' in field && field.name === name) as unknown as
    | { access?: { create?: FieldAccess; update?: FieldAccess } }
    | undefined

const refusal = (
  data: Record<string, unknown>,
  originalDoc?: Record<string, unknown>,
): Promise<string> =>
  beforeValidate(Alerts, createFakePayload([], member).req, { data, originalDoc }).then(
    () => '',
    messageOf,
  )

describe('alerts access', () => {
  it('lets an active member own the whole row but not another tenant’s', () => {
    expect(asks(Alerts.access?.create, member)).toBe(true)
    expect(asks(Alerts.access?.read, member)).toEqual({ owner: { equals: 2 } })
    expect(asks(Alerts.access?.update, member)).toEqual({ owner: { equals: 2 } })
    expect(asks(Alerts.access?.delete, member)).toEqual({ owner: { equals: 2 } })
  })

  it('shuts an suspended account out entirely', () => {
    expect(asks(Alerts.access?.create, suspended)).toBe(false)
    expect(asks(Alerts.access?.read, suspended)).toBe(false)
  })

  it('lets the prices agent through, because it stamps the cooldown', () => {
    expect(asks(Alerts.access?.update, agent)).toBe(true)
  })

  it('keeps lastFiredAt out of a member’s reach and inside the machine’s', () => {
    const access = fieldOf(Alerts, 'lastFiredAt')?.access

    expect(fieldAsks(access?.update, member)).toBe(false)
    expect(fieldAsks(access?.update, agent)).toBe(true)
    expect(fieldAsks(access?.update, owner)).toBe(true)
  })

  it('guards lastFiredAt on create too, a fresh row being able to carry one', () => {
    const access = fieldOf(Alerts, 'lastFiredAt')?.access

    expect(fieldAsks(access?.create, member)).toBe(false)
    expect(fieldAsks(access?.create, agent)).toBe(true)
  })
})

describe('alert-events access', () => {
  it('is written by the machine and never created by a member', () => {
    expect(asks(AlertEvents.access?.create, agent)).toBe(true)
    expect(asks(AlertEvents.access?.create, member)).toBe(false)
  })

  it('lets a member read, update and clear out only their own rows', () => {
    expect(asks(AlertEvents.access?.read, member)).toEqual({ owner: { equals: 2 } })
    expect(asks(AlertEvents.access?.update, member)).toEqual({ owner: { equals: 2 } })
    expect(asks(AlertEvents.access?.delete, member)).toEqual({ owner: { equals: 2 } })
  })

  it('pins a version read to the owner as every other tenant collection does', () => {
    expect(asks(AlertEvents.access?.readVersions, member)).toEqual({
      'version.owner': { equals: 2 },
    })
    expect(asks(AlertEvents.access?.readVersions, suspended)).toBe(false)
  })

  it('shuts an suspended account out of its inbox entirely', () => {
    expect(asks(AlertEvents.access?.read, suspended)).toBe(false)
    expect(asks(AlertEvents.access?.delete, suspended)).toBe(false)
  })

  it('leaves acknowledgedAt as the one field a member may write', () => {
    for (const name of ['alert', 'firedAt', 'message', 'price', 'currency']) {
      const access = fieldOf(AlertEvents, name)?.access

      expect(fieldAsks(access?.update, member), `${name} was member-writable`).toBe(false)
      expect(fieldAsks(access?.update, agent), `${name} was not machine-writable`).toBe(true)
    }

    expect(fieldOf(AlertEvents, 'acknowledgedAt')?.access).toBeUndefined()
  })
})

describe('alert validation', () => {
  it('insists on exactly one subject', async () => {
    expect(await refusal({ rule: 'enters-buy-zone' })).toContain('watches something')
    expect(await refusal({ rule: 'enters-buy-zone', research: 1, holding: 2 })).toContain(
      'watches one thing',
    )
    expect(await refusal({ rule: 'enters-buy-zone', research: 1 })).toBe('')
  })

  it('reads the subject through the row already stored on an update', async () => {
    expect(await refusal({ rule: 'enters-buy-zone' }, { research: 1 })).toBe('')
  })

  it('requires a threshold for the rules that compare against one', async () => {
    expect(await refusal({ rule: 'crosses-above', research: 1 })).toContain('needs a number')
    expect(await refusal({ rule: 'day-move-exceeds-pct', research: 1 })).toContain('needs a number')
    expect(
      await refusal({ rule: 'crosses-below', research: 1, threshold: 10, currency: 'EUR' }),
    ).toBe('')
  })

  it('refuses a threshold on the rule that reads the zone instead', async () => {
    expect(await refusal({ rule: 'enters-buy-zone', research: 1, threshold: 10 })).toContain(
      'takes no threshold',
    )
  })

  it('requires a currency on a crossing rule, so no price is compared across currencies', async () => {
    expect(await refusal({ rule: 'crosses-above', research: 1, threshold: 10 })).toContain(
      'needs the currency',
    )
    expect(await refusal({ rule: 'crosses-below', research: 1, threshold: 10 })).toContain(
      'needs the currency',
    )
    expect(
      await refusal({ rule: 'crosses-above', research: 1, threshold: 10, currency: 'GBP' }),
    ).toBe('')
  })

  it('reads the currency through the row already stored on an update', async () => {
    expect(
      await refusal({ rule: 'crosses-above', threshold: 10 }, { research: 1, currency: 'EUR' }),
    ).toBe('')
  })

  it('refuses a currency on the rule that reads the zone instead', async () => {
    expect(await refusal({ rule: 'enters-buy-zone', research: 1, currency: 'EUR' })).toContain(
      'takes no currency',
    )
  })

  it('refuses a currency on the percentage rule, which no currency applies to', async () => {
    expect(
      await refusal({ rule: 'day-move-exceeds-pct', research: 1, threshold: 5, currency: 'EUR' }),
    ).toContain('no currency applies')
    expect(await refusal({ rule: 'day-move-exceeds-pct', research: 1, threshold: 5 })).toBe('')
  })

  it('refuses a percentage move of zero, which every quote meets', async () => {
    expect(await refusal({ rule: 'day-move-exceeds-pct', research: 1, threshold: 0 })).toContain(
      'greater than zero',
    )
  })

  it('refuses a negative percentage move, the rule reading the size of the move', async () => {
    expect(await refusal({ rule: 'day-move-exceeds-pct', research: 1, threshold: -5 })).toContain(
      'greater than zero',
    )
  })

  it('refuses a zero threshold arriving as an update on top of a stored rule', async () => {
    expect(
      await refusal({ threshold: 0 }, { rule: 'day-move-exceeds-pct', research: 1, threshold: 5 }),
    ).toContain('greater than zero')
  })

  it.each([
    ['crosses-above', -5],
    ['crosses-above', 0],
    ['crosses-below', -5],
    ['crosses-below', 0],
  ])('refuses %s at %d, a price no quote ever crosses', async (rule, threshold) => {
    expect(await refusal({ rule, holding: 1, threshold, currency: 'EUR' })).toContain(
      'greater than zero',
    )
  })

  it('refuses a zero price arriving as an update on top of a stored crossing rule', async () => {
    expect(
      await refusal(
        { threshold: 0 },
        { rule: 'crosses-below', holding: 1, threshold: 9, currency: 'EUR' },
      ),
    ).toContain('greater than zero')
  })

  it('accepts the smallest price the threshold input offers', async () => {
    expect(
      await refusal({ rule: 'crosses-above', research: 1, threshold: 0.01, currency: 'EUR' }),
    ).toBe('')
    expect(
      await refusal({ rule: 'crosses-below', holding: 1, threshold: 0.01, currency: 'EUR' }),
    ).toBe('')
  })
})
