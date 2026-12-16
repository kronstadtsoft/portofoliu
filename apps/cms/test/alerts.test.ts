import type {
  Access,
  CollectionAfterDeleteHook,
  CollectionBeforeValidateHook,
  CollectionConfig,
  FieldAccess,
} from 'payload'
import { describe, expect, it } from 'vitest'
import { AlertEvents } from '../src/collections/AlertEvents'
import { Alerts } from '../src/collections/Alerts'
import { Holdings } from '../src/collections/Holdings'
import { Research } from '../src/collections/Research'
import type { User } from '../src/payload-types'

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

const validators = Alerts.hooks?.beforeValidate as readonly CollectionBeforeValidateHook[]

const validate = (data: Record<string, unknown>, originalDoc?: Record<string, unknown>) => {
  for (const hook of validators.slice(2)) {
    hook({
      data,
      operation: 'create',
      originalDoc,
      req: {},
    } as unknown as Parameters<CollectionBeforeValidateHook>[0])
  }
}

const refusal = (data: Record<string, unknown>, originalDoc?: Record<string, unknown>): string => {
  try {
    validate(data, originalDoc)
  } catch (error) {
    const errors = (error as { data?: { errors?: readonly { message?: string }[] } }).data?.errors

    return errors?.[0]?.message ?? String(error)
  }

  return ''
}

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
  it('insists on exactly one subject', () => {
    expect(() => validate({ rule: 'enters-buy-zone' })).toThrow()
    expect(() => validate({ rule: 'enters-buy-zone', research: 1, holding: 2 })).toThrow()
    expect(() => validate({ rule: 'enters-buy-zone', research: 1 })).not.toThrow()
  })

  it('reads the subject through the row already stored on an update', () => {
    expect(() => validate({ rule: 'enters-buy-zone' }, { research: 1 })).not.toThrow()
  })

  it('requires a threshold for the rules that compare against one', () => {
    expect(refusal({ rule: 'crosses-above', research: 1 })).toContain('needs a number')
    expect(refusal({ rule: 'day-move-exceeds-pct', research: 1 })).toContain('needs a number')
    expect(() =>
      validate({ rule: 'crosses-below', research: 1, threshold: 10, currency: 'EUR' }),
    ).not.toThrow()
  })

  it('refuses a threshold on the rule that reads the zone instead', () => {
    expect(refusal({ rule: 'enters-buy-zone', research: 1, threshold: 10 })).toContain(
      'takes no threshold',
    )
  })

  it('requires a currency on a crossing rule, so no price is compared across currencies', () => {
    expect(refusal({ rule: 'crosses-above', research: 1, threshold: 10 })).toContain(
      'needs the currency',
    )
    expect(refusal({ rule: 'crosses-below', research: 1, threshold: 10 })).toContain(
      'needs the currency',
    )
    expect(() =>
      validate({ rule: 'crosses-above', research: 1, threshold: 10, currency: 'GBP' }),
    ).not.toThrow()
  })

  it('reads the currency through the row already stored on an update', () => {
    expect(() =>
      validate({ rule: 'crosses-above', threshold: 10 }, { research: 1, currency: 'EUR' }),
    ).not.toThrow()
  })

  it('refuses a currency on the rule that reads the zone instead', () => {
    expect(refusal({ rule: 'enters-buy-zone', research: 1, currency: 'EUR' })).toContain(
      'takes no currency',
    )
  })

  it('refuses a currency on the percentage rule, which no currency applies to', () => {
    expect(
      refusal({ rule: 'day-move-exceeds-pct', research: 1, threshold: 5, currency: 'EUR' }),
    ).toContain('no currency applies')
    expect(() =>
      validate({ rule: 'day-move-exceeds-pct', research: 1, threshold: 5 }),
    ).not.toThrow()
  })

  it('refuses a percentage move of zero, which every quote meets', () => {
    expect(refusal({ rule: 'day-move-exceeds-pct', research: 1, threshold: 0 })).toContain(
      'greater than zero',
    )
  })

  it('refuses a negative percentage move, the rule reading the size of the move', () => {
    expect(refusal({ rule: 'day-move-exceeds-pct', research: 1, threshold: -5 })).toContain(
      'greater than zero',
    )
  })

  it('refuses a zero threshold arriving as an update on top of a stored rule', () => {
    expect(() =>
      validate({ threshold: 0 }, { rule: 'day-move-exceeds-pct', research: 1, threshold: 5 }),
    ).toThrow()
  })

  it.each([
    ['crosses-above', -5],
    ['crosses-above', 0],
    ['crosses-below', -5],
    ['crosses-below', 0],
  ])('refuses %s at %d, a price no quote ever crosses', (rule, threshold) => {
    expect(refusal({ rule, holding: 1, threshold, currency: 'EUR' })).toContain('greater than zero')
  })

  it('refuses a zero price arriving as an update on top of a stored crossing rule', () => {
    expect(
      refusal(
        { threshold: 0 },
        { rule: 'crosses-below', holding: 1, threshold: 9, currency: 'EUR' },
      ),
    ).toContain('greater than zero')
  })

  it('accepts the smallest price the threshold input offers', () => {
    expect(refusal({ rule: 'crosses-above', research: 1, threshold: 0.01, currency: 'EUR' })).toBe(
      '',
    )
    expect(refusal({ rule: 'crosses-below', holding: 1, threshold: 0.01, currency: 'EUR' })).toBe(
      '',
    )
  })
})

describe('alert cascade', () => {
  const deletions = (collection: CollectionConfig, doc: Record<string, unknown>, id: number) => {
    const calls: { readonly collection: string; readonly where: unknown }[] = []
    const req = {
      context: {},
      payload: {
        delete: (args: { collection: string; where: unknown }) => {
          calls.push({ collection: args.collection, where: args.where })

          return Promise.resolve({ docs: [], errors: [] })
        },
      },
    }
    const hooks = (collection.hooks?.afterDelete ?? []) as readonly CollectionAfterDeleteHook[]

    return Promise.all(
      hooks.map((hook) =>
        hook({ doc, id, req } as unknown as Parameters<CollectionAfterDeleteHook>[0]),
      ),
    ).then(() => calls)
  }

  it('takes a note’s alerts with it, so none is left orphaned against the quota', async () => {
    expect(await deletions(Research, { id: 9, owner: 2 }, 9)).toEqual([
      {
        collection: 'alerts',
        where: { and: [{ owner: { equals: 2 } }, { research: { equals: 9 } }] },
      },
    ])
  })

  it('takes a holding’s alerts with it on the same terms', async () => {
    expect(await deletions(Holdings, { id: 4, owner: 2 }, 4)).toEqual([
      {
        collection: 'alerts',
        where: { and: [{ owner: { equals: 2 } }, { holding: { equals: 4 } }] },
      },
    ])
  })

  it('falls back to the subject alone when the deleted row named no owner', async () => {
    expect(await deletions(Research, { id: 9, owner: null }, 9)).toEqual([
      { collection: 'alerts', where: { research: { equals: 9 } } },
    ])
  })
})
