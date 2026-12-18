import { APIError, type PayloadRequest } from 'payload'
import { describe, expect, it } from 'vitest'
import {
  changePassword,
  DISCONNECT_MISSING_MESSAGE,
  DISCONNECTED_UNSAVED_MESSAGE,
} from '../src/auth/changePassword'
import {
  INVALID_CURRENT_PASSWORD_CODE,
  INVALID_CURRENT_PASSWORD_MESSAGE,
} from '../src/auth/currentPassword'
import { passwordMatches } from '../src/auth/passwordCheck'
import { ACCESS_AFTER_CHANGE, CHANGING_PASSWORD, CHECKED_HASH } from '../src/auth/passwordContext'
import { Users } from '../src/collections/Users'
import {
  HELD_PASSWORD,
  ROMANIAN_PASSWORD,
  STORED_PASSWORD,
  STORED_ROMANIAN_PASSWORD,
} from './fakes/password'

const CURRENT = HELD_PASSWORD

const STORED = STORED_PASSWORD

const STRONG = 'a quiet ledger by the harbour'

const member = { id: 2, email: 'bob@qa.portofoliu.app', role: 'member', status: 'active' }

// Payload's update as the patch leaves it: the collection's afterChange hooks run once the row is
// written, and a failed sign-out after the write is thrown only after them.
const staged = (
  body: unknown,
  user: unknown = { ...member, collection: 'users' },
  failure?: { error: Error; saved: boolean },
) => {
  const lookups: unknown[] = []
  const updates: Record<string, unknown>[] = []
  const deleted: unknown[] = []
  const mailed: string[] = []
  const rowWrites: unknown[] = []
  const text = JSON.stringify(body)
  const req = {
    body: text,
    context: {},
    headers: new Headers({ 'Content-Type': 'application/json' }),
    method: 'POST',
    payload: {
      db: {
        deleteMany: (args: unknown) => {
          deleted.push(args)
          return Promise.resolve()
        },
        findOne: (args: unknown) => {
          lookups.push(args)
          return Promise.resolve({ ...member, ...STORED })
        },
        updateOne: ({ collection, data, id }: Record<string, unknown>) => {
          rowWrites.push({ collection, data, id })
          return Promise.resolve(null)
        },
      },
      logger: { error: () => undefined },
      sendEmail: (message: { subject: string }) => {
        mailed.push(message.subject)
        return Promise.resolve()
      },
      update: async (args: Record<string, unknown>) => {
        updates.push(args)
        Object.assign(req.context, args['context'])
        const doc = { ...member, ...(args['data'] as object) }
        if (failure?.saved === false) {
          throw failure.error
        }
        for (const hook of Users.hooks?.afterChange ?? []) {
          await hook({
            collection: Users,
            context: req.context,
            data: args['data'],
            doc,
            operation: 'update',
            previousDoc: { ...member, _verified: true },
            req,
          } as never)
        }
        if (failure !== undefined) {
          throw failure.error
        }
        return doc
      },
    },
    text: () => Promise.resolve(text),
    user,
  } as unknown as PayloadRequest
  const run = async () => {
    const response = (await changePassword.handler(req)) as Response
    await new Promise((resolve) => setTimeout(resolve, 0))
    return response
  }
  return { deleted, lookups, mailed, rowWrites, run, updates }
}

describe('checking a password without signing in', () => {
  it('accepts the password Payload hashed, and nothing else', async () => {
    expect(await passwordMatches(STORED, CURRENT)).toBe(true)
    expect(await passwordMatches(STORED, `${CURRENT} `)).toBe(false)
    expect(await passwordMatches(null, CURRENT)).toBe(false)
  })

  it('accepts a Romanian password typed with combining marks as the composed one it stored', async () => {
    const decomposed = ROMANIAN_PASSWORD.normalize('NFD')
    const commaBelow = ROMANIAN_PASSWORD.replaceAll('ș', 's\u0326').replaceAll('ț', 't\u0326')

    expect(decomposed).not.toBe(ROMANIAN_PASSWORD)
    expect(commaBelow).not.toBe(ROMANIAN_PASSWORD)
    for (const typed of [ROMANIAN_PASSWORD, decomposed, commaBelow]) {
      expect(await passwordMatches(STORED_ROMANIAN_PASSWORD, typed)).toBe(true)
    }
    expect(await passwordMatches(STORED_ROMANIAN_PASSWORD, 'sedinta la banca din Brasov')).toBe(
      false,
    )
  })
})

describe('POST /api/users/change-password', () => {
  it('is registered on the users collection', () => {
    expect(Users.endpoints).toContain(changePassword)
    expect(changePassword.path).toBe('/change-password')
  })

  it('refuses a caller with no session', async () => {
    const { run, updates } = staged(
      { currentPassword: CURRENT, newPassword: STRONG, disconnect: true },
      null,
    )

    expect((await run()).status).toBe(401)
    expect(updates).toHaveLength(0)
  })

  it('refuses a personal API key, a suspended account and the agent', async () => {
    const keyed = { ...member, collection: 'users', _strategy: 'personal-api-key' }
    const suspended = { ...member, collection: 'users', status: 'suspended' }
    const agent = { ...member, collection: 'users', role: 'agent' }

    for (const user of [keyed, suspended, agent]) {
      const { run, updates } = staged(
        { currentPassword: CURRENT, newPassword: STRONG, disconnect: true },
        user,
      )
      expect((await run()).status).toBe(403)
      expect(updates).toHaveLength(0)
    }
  })

  it('refuses a change that does not say whether to disconnect, and touches nothing', async () => {
    for (const disconnect of [undefined, 'true', 1, null]) {
      const { deleted, lookups, run, updates } = staged({
        currentPassword: CURRENT,
        newPassword: STRONG,
        disconnect,
      })

      const response = await run()

      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({
        errors: [{ message: DISCONNECT_MISSING_MESSAGE }],
      })
      expect([...deleted, ...lookups, ...updates]).toEqual([])
    }
  })

  it('refuses a weak new password with the reason, before it checks the current one', async () => {
    const { lookups, run } = staged({
      currentPassword: CURRENT,
      newPassword: 'password2026!',
      disconnect: true,
    })

    const response = await run()

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      errors: [{ message: expect.stringMatching(/common passwords/) }],
    })
    expect(lookups).toHaveLength(0)
  })

  it('answers a wrong current password with the code apps/web reads', async () => {
    const { run, updates } = staged({
      currentPassword: 'not it at all',
      newPassword: STRONG,
      disconnect: true,
    })

    const response = await run()

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      errors: [{ message: INVALID_CURRENT_PASSWORD_MESSAGE }],
      code: INVALID_CURRENT_PASSWORD_CODE,
    })
    expect(updates).toHaveLength(0)
  })

  it('checks the current password of the signed-in account, not one the body names', async () => {
    const { lookups, run } = staged({
      currentPassword: CURRENT,
      newPassword: STRONG,
      disconnect: true,
      email: 'carol@qa.portofoliu.app',
    })

    await run()

    expect(lookups).toEqual([expect.objectContaining({ where: { id: { equals: member.id } } })])
  })

  it('sets the password, removes keys and connections when asked, and mails the member', async () => {
    const { deleted, mailed, run, updates } = staged({
      currentPassword: CURRENT,
      newPassword: STRONG,
      disconnect: true,
    })

    const response = await run()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, access: 'ended' })
    expect(updates).toEqual([
      expect.objectContaining({
        context: {
          [ACCESS_AFTER_CHANGE]: 'ended',
          [CHANGING_PASSWORD]: true,
          [CHECKED_HASH]: STORED.hash,
        },
        data: { password: STRONG },
        id: member.id,
      }),
    ])
    expect(deleted).toEqual([
      expect.objectContaining({ collection: 'api-keys', where: { owner: { equals: member.id } } }),
    ])
    expect(mailed).toEqual(['Your Portofoliu password was changed'])
  })

  it('turns off the Payload API key on the row along with the keys and connections', async () => {
    const { rowWrites, run } = staged({
      currentPassword: CURRENT,
      newPassword: STRONG,
      disconnect: true,
    })

    expect((await run()).status).toBe(200)
    expect(rowWrites).toEqual([
      {
        collection: 'users',
        data: { apiKey: null, apiKeyIndex: null, enableAPIKey: false },
        id: member.id,
      },
    ])
  })

  it('keeps keys and connections when the member unticks the box', async () => {
    const { deleted, run } = staged({
      currentPassword: CURRENT,
      newPassword: STRONG,
      disconnect: false,
    })

    expect((await run()).status).toBe(200)
    expect(deleted).toEqual([])
  })

  it('keeps the Payload API key on the row too when the box is unticked', async () => {
    const { rowWrites, run } = staged({
      currentPassword: CURRENT,
      newPassword: STRONG,
      disconnect: false,
    })

    expect((await run()).status).toBe(200)
    expect(rowWrites).toEqual([])
  })

  it('still mails the member when the password was saved but the sign-out after it failed', async () => {
    const { mailed, run } = staged(
      { currentPassword: CURRENT, newPassword: STRONG, disconnect: false },
      { ...member, collection: 'users' },
      { error: new Error('D1 is unavailable'), saved: true },
    )

    await expect(run()).rejects.toThrow('D1 is unavailable')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(mailed).toEqual(['Your Portofoliu password was changed'])
  })

  it('refuses with a clear answer when a reset replaced the password after the check', async () => {
    const refused = new APIError(
      'The password was changed elsewhere after the current one was checked, so this change was not saved.',
      409,
      null,
      true,
    )
    const { mailed, run } = staged(
      { currentPassword: CURRENT, newPassword: STRONG, disconnect: true },
      { ...member, collection: 'users' },
      { error: refused, saved: false },
    )

    const response = await run()

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      errors: [{ message: DISCONNECTED_UNSAVED_MESSAGE }],
    })
    expect(mailed).toEqual([])
  })
})
