import type {
  CollectionBeforeChangeHook,
  CollectionBeforeOperationHook,
  CollectionBeforeValidateHook,
} from 'payload'
import { describe, expect, it } from 'vitest'
import { RESETTING_PASSWORD } from '../src/auth/passwordContext'
import { endAccessOnReset, endResetLink, guardResetPassword } from '../src/auth/passwordRules'
import { Users } from '../src/collections/Users'

type ValidateArgs = Parameters<CollectionBeforeValidateHook>[0]

const BOB = 2

const stored = () => ({
  id: BOB,
  email: 'bob@e2e.invalid',
  enableAPIKey: true,
  apiKey: 'the-encrypted-payload-api-key',
  apiKeyIndex: 'the-api-key-index',
  sessions: [{ id: 'a-session' }],
})

const reset = async (data: Record<string, unknown>, context: Record<string, unknown>) => {
  const rowWrites: unknown[] = []
  const deleted: unknown[] = []
  const req = {
    context,
    payload: {
      db: {
        deleteMany: (args: { collection: string }) => {
          deleted.push(args.collection)
          return Promise.resolve()
        },
        updateOne: ({ collection, data: written, id }: Record<string, unknown>) => {
          rowWrites.push({ collection, data: written, id })
          return Promise.resolve(null)
        },
      },
      logger: { error: () => undefined },
    },
  }
  const result = await endAccessOnReset({
    data,
    operation: 'update',
    req,
  } as unknown as ValidateArgs)
  return { deleted, result, rowWrites }
}

describe('what a password reset ends', () => {
  it('ends the sessions, the keys and the Payload API key, on the row Payload writes back', async () => {
    const { deleted, result, rowWrites } = await reset(stored(), { [RESETTING_PASSWORD]: true })

    expect(result).toMatchObject({
      apiKey: null,
      apiKeyIndex: null,
      enableAPIKey: false,
      sessions: [],
    })
    expect(deleted).toEqual(['api-keys'])
    expect(rowWrites).toEqual([
      {
        collection: 'users',
        data: { apiKey: null, apiKeyIndex: null, enableAPIKey: false },
        id: BOB,
      },
    ])
  })

  it('leaves every other write alone', async () => {
    const { deleted, result, rowWrites } = await reset(stored(), {})

    expect(result).toEqual(stored())
    expect(deleted).toEqual([])
    expect(rowWrites).toEqual([])
  })
})

type ChangeArgs = Parameters<CollectionBeforeChangeHook>[0]

const linkHolder = {
  id: BOB,
  email: 'bob@e2e.invalid',
  status: 'active',
  resetPasswordToken: 'a-link-seen-once',
  resetPasswordExpiration: '2026-12-17T10:00:00.000Z',
}

const changing = (data: Record<string, unknown>) =>
  endResetLink({
    data,
    operation: 'update',
    originalDoc: linkHolder,
    req: { context: {} },
  } as unknown as ChangeArgs)

describe('a reset link and the credentials it was sent under', () => {
  it('ends with a new password, a new address or a suspension', () => {
    for (const data of [
      { password: 'a quiet ledger by the harbour' },
      { email: 'robert@e2e.invalid' },
      { status: 'suspended' },
    ]) {
      expect(changing(data), JSON.stringify(data)).toMatchObject({
        resetPasswordToken: null,
        resetPasswordExpiration: null,
      })
    }
  })

  it('outlives a write that changes none of them', () => {
    for (const data of [{ name: 'Bob' }, { email: ' BOB@e2e.invalid ' }, { status: 'active' }]) {
      expect(changing(data), JSON.stringify(data)).not.toHaveProperty('resetPasswordToken')
    }
  })

  it('runs on every write to a member', () => {
    expect(Users.hooks?.beforeChange).toContain(endResetLink)
  })
})

describe('a reset link used by a suspended member', () => {
  it('is refused with the suspended answer before anything is looked at or written', async () => {
    const written: string[] = []
    const req = {
      context: {},
      payload: {
        db: {
          findOne: () => Promise.resolve({ ...linkHolder, status: 'suspended' }),
          updateOne: () => {
            written.push('updateOne')
            return Promise.resolve(null)
          },
        },
      },
    }

    await expect(
      guardResetPassword({
        args: { data: { password: 'a quiet ledger by the harbour', token: 'a-link-seen-once' } },
        operation: 'resetPassword',
        req,
      } as unknown as Parameters<CollectionBeforeOperationHook>[0]),
    ).rejects.toMatchObject({ status: 403, data: { code: 'account-suspended' } })
    expect(req.context).toEqual({})
    expect(written).toEqual([])
  })
})
