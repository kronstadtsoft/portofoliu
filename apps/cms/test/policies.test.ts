import { POLICY_TITLE } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { provisionAccount } from '../src/auth/provision'
import { demoteOtherCurrent } from '../src/hooks/policyCurrent'
import type { User } from '../src/payload-types'
import { createFakePayload, type OwnedRow } from './fakes/payload'

const BOB = 2

const ALICE = 3

const bob = { id: BOB, role: 'member', status: 'active' } as Pick<User, 'id' | 'role' | 'status'>

type DemoteArgs = Parameters<typeof demoteOtherCurrent>[0]

const policy = (id: number, status: string, owner = BOB): OwnedRow => ({
  collection: 'policies',
  id,
  owner,
  status,
  title: POLICY_TITLE,
})

const saving = (doc: OwnedRow, rows: readonly OwnedRow[]) => {
  const fake = createFakePayload(rows, bob)
  const args = { doc, req: fake.req } as unknown as DemoteArgs
  return { ...fake, run: () => Promise.resolve(demoteOtherCurrent(args)) }
}

const archived = (updates: readonly { id: number | string | null; data: unknown }[]) =>
  updates.map((update) => update.id)

describe('demoteOtherCurrent', () => {
  it('archives the policy that was current when another is saved as current', async () => {
    const saved = policy(2, 'current')
    const { run, updates } = saving(saved, [saved, policy(1, 'current'), policy(3, 'draft')])

    await run()

    expect(archived(updates)).toEqual([1])
    expect(updates[0]).toMatchObject({
      collection: 'policies',
      data: { status: 'archived' },
      overrideAccess: true,
    })
  })

  it('never demotes the document being saved', async () => {
    const saved = policy(7, 'current')
    const { run, updates } = saving(saved, [saved])

    await run()

    expect(updates).toHaveLength(0)
  })

  it('leaves another tenant’s current policy alone', async () => {
    const saved = policy(2, 'current')
    const { run, updates } = saving(saved, [saved, policy(9, 'current', ALICE)])

    await run()

    expect(updates).toHaveLength(0)
  })

  it('leaves drafts and archived documents alone', async () => {
    const saved = policy(2, 'current')
    const { run, updates } = saving(saved, [saved, policy(4, 'draft'), policy(5, 'archived')])

    await run()

    expect(updates).toHaveLength(0)
  })

  it('does nothing at all when the saved document is not current', async () => {
    const saved = policy(2, 'draft')
    const { calls, run, updates } = saving(saved, [saved, policy(1, 'current')])

    await run()

    expect(updates).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })
})

const provisioning = (rows: readonly OwnedRow[]) => {
  const fake = createFakePayload(rows, null)
  const run = async () => {
    await provisionAccount(BOB, fake.req)
  }
  const seeded = () => fake.creates.filter((call) => call.collection === 'policies')
  return { run, seeded }
}

describe('provisioning policies', () => {
  it('seeds one current methodology document when an account first becomes usable', async () => {
    const { run, seeded } = provisioning([])

    await run()

    expect(seeded()).toHaveLength(1)
    expect(seeded()[0]).toMatchObject({
      collection: 'policies',
      data: { owner: BOB, status: 'current', title: POLICY_TITLE },
      overrideAccess: true,
    })
  })

  it('seeds nothing when the account already owns a policy', async () => {
    const { run, seeded } = provisioning([policy(1, 'draft')])

    await run()

    expect(seeded()).toHaveLength(0)
  })
})
