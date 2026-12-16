import { describe, expect, it } from 'vitest'
import { rejectDuplicateNamePerOwner } from '../src/collections/Tags'
import type { Tag, User } from '../src/payload-types'
import { createFakePayload, type OwnedRow } from './fakes/payload'

const ALICE = 1

const BOB = 2

const bob = { id: BOB, role: 'member', status: 'active' } as Pick<User, 'id' | 'role' | 'status'>

const TABLE: readonly OwnedRow[] = [
  { id: 100, name: 'Berkshire', owner: ALICE },
  { id: 10, name: 'Utilities', owner: BOB },
  { id: 11, name: 'Watchlist', owner: BOB },
]

type HookArgs = Parameters<typeof rejectDuplicateNamePerOwner>[0]

interface Attempt {
  readonly claims: number
  readonly name: string
  readonly self?: number
}

const attempt = ({ claims, name, self }: Attempt) => {
  const { req, calls } = createFakePayload(TABLE, bob)
  const original = TABLE.find((row) => row.id === self)
  const args = {
    data: { name, owner: claims } as Partial<Tag>,
    operation: self === undefined ? 'create' : 'update',
    originalDoc: original as Tag | undefined,
    req,
  } as unknown as HookArgs

  return { calls, run: () => Promise.resolve(rejectDuplicateNamePerOwner(args)) }
}

const refusalOf = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run()
  } catch (error) {
    const { errors } = (error as { data: { errors: readonly { message: string }[] } }).data

    return errors.map((entry) => entry.message).join(' ')
  }

  return ''
}

describe('rejectDuplicateNamePerOwner', () => {
  it('does not tell a member whether another account has a tag by that name', async () => {
    const { run } = attempt({ claims: ALICE, name: 'Berkshire', self: 10 })

    expect(await refusalOf(run)).toBe('')
  })

  it('looks only at rows the requester owns, whatever owner the body claims', async () => {
    const { calls, run } = attempt({ claims: ALICE, name: 'Berkshire', self: 10 })

    await run().catch(() => undefined)

    const [call] = calls

    expect(call?.overrideAccess).not.toBe(true)
    expect(JSON.stringify(call?.where)).toContain(`"equals":${BOB}`)
    expect(JSON.stringify(call?.where)).not.toContain(`"equals":${ALICE}`)
  })

  it('still refuses a name the requester already uses, even under a borrowed owner', async () => {
    const { run } = attempt({ claims: ALICE, name: 'Watchlist', self: 10 })

    expect(await refusalOf(run)).toContain('You already have a tag called "Watchlist"')
  })

  it('refuses a duplicate on create', async () => {
    const { run } = attempt({ claims: BOB, name: 'Watchlist' })

    expect(await refusalOf(run)).toContain('You already have a tag called "Watchlist"')
  })

  it('lets two accounts use the same name', async () => {
    const { run } = attempt({ claims: BOB, name: 'Berkshire' })

    expect(await refusalOf(run)).toBe('')
  })
})
