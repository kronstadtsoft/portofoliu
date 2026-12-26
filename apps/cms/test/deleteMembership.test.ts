import type { Access, PayloadRequest } from 'payload'
import { describe, expect, it } from 'vitest'
import { INVALID_CURRENT_PASSWORD_CODE } from '../src/auth/currentPassword'
import { deleteMembership, farewell } from '../src/auth/deleteMembership'
import { Users } from '../src/collections/Users'
import { SYSTEM_ERASURE } from '../src/hooks/erasureLedger'
import { HELD_PASSWORD, STORED_PASSWORD } from './fakes/password'

const BOB = 2

const deleteRule = Users.access?.delete as Access

const member = { id: BOB, email: 'bob@qa.portofoliu.app', role: 'member', status: 'active' }

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

const staged = (body: unknown, user: unknown = { ...member, collection: 'users' }) => {
  const erased: unknown[] = []
  const text = JSON.stringify(body)
  const req = {
    body: text,
    context: {},
    headers: new Headers({ 'Content-Type': 'application/json' }),
    method: 'POST',
    text: () => Promise.resolve(text),
    user,
  } as unknown as PayloadRequest
  req.payload = {
    db: { findOne: () => Promise.resolve({ ...member, ...STORED_PASSWORD }) },
    delete: (args: { id: number }) => {
      const allowed = deleteRule({ req } as Parameters<Access>[0])
      erased.push({ allowed, id: args.id })
      return Promise.resolve({})
    },
  } as unknown as PayloadRequest['payload']
  return { erased, run: async () => (await deleteMembership.handler(req)) as Response }
}

describe('deleting one own membership', () => {
  it('deletes the member, and only the member, once the password matches', async () => {
    const { erased, run } = staged({ currentPassword: HELD_PASSWORD })

    expect((await run()).status).toBe(200)
    expect(erased).toEqual([{ allowed: { id: { equals: BOB } }, id: BOB }])
  })

  it('deletes nothing when the password does not match', async () => {
    const { erased, run } = staged({ currentPassword: 'not the password at all' })

    const response = await run()

    expect(response.status).toBe(400)
    expect(((await response.json()) as { code?: string }).code).toBe(INVALID_CURRENT_PASSWORD_CODE)
    expect(erased).toHaveLength(0)
  })

  it('refuses a personal API key before it looks at any password', async () => {
    const { erased, run } = staged(
      { currentPassword: HELD_PASSWORD },
      { ...member, collection: 'users', _strategy: 'personal-api-key' },
    )

    expect((await run()).status).toBe(403)
    expect(erased).toHaveLength(0)
  })

  it('refuses a request with nobody signed in', async () => {
    const { erased, run } = staged({ currentPassword: HELD_PASSWORD }, null)

    expect((await run()).status).toBe(401)
    expect(erased).toHaveLength(0)
  })
})

describe('the farewell mail', () => {
  const sent = (
    doc: Record<string, unknown>,
    sendEmail: () => Promise<unknown>,
    context: Record<string, unknown> = {},
  ) => {
    const logged: unknown[] = []
    const req = {
      context,
      payload: { logger: { error: (entry: unknown) => logged.push(entry) }, sendEmail },
    } as unknown as PayloadRequest
    farewell({ doc, id: BOB, req } as unknown as Parameters<typeof farewell>[0])
    return logged
  }

  it('tells a confirmed member their membership is gone', async () => {
    const subjects: string[] = []
    sent({ ...member, _verified: true }, (...args: unknown[]) => {
      subjects.push((args[0] as { subject: string }).subject)
      return Promise.resolve()
    })
    await settled()

    expect(subjects).toEqual(['Your Portofoliu membership was deleted'])
  })

  it('writes nothing to an address that was never confirmed', async () => {
    let calls = 0
    sent({ ...member, _verified: false }, () => {
      calls += 1
      return Promise.resolve()
    })
    await settled()

    expect(calls).toBe(0)
  })

  it('writes nothing for a system erasure such as an erasure-ledger replay or retention purge', async () => {
    let calls = 0
    sent(
      { ...member, _verified: true },
      () => {
        calls += 1
        return Promise.resolve()
      },
      { [SYSTEM_ERASURE]: true },
    )
    await settled()

    expect(calls).toBe(0)
  })

  it('only logs a mail that fails, since the deletion already happened', async () => {
    const logged = sent({ ...member, _verified: true }, () => Promise.reject(new Error('down')))
    await settled()

    expect(logged).toHaveLength(1)
  })
})
