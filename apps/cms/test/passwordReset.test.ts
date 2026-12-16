import type { CollectionBeforeValidateHook } from 'payload'
import { describe, expect, it } from 'vitest'
import { RESETTING_PASSWORD } from '../src/auth/passwordContext'
import { endAccessOnReset } from '../src/auth/passwordRules'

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
