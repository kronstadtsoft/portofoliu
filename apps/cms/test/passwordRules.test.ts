import type {
  CollectionBeforeOperationHook,
  CollectionBeforeValidateHook,
  PayloadRequest,
} from 'payload'
import { describe, expect, it } from 'vitest'
import { RESETTING_PASSWORD } from '../src/auth/passwordContext'
import { Users } from '../src/collections/Users'

const beforeOperation = (Users.hooks?.beforeOperation ?? []) as CollectionBeforeOperationHook[]

const beforeValidate = (Users.hooks?.beforeValidate ?? []) as CollectionBeforeValidateHook[]

const holder = { id: 3, email: 'ana.popescu@e2e.invalid', name: 'Ana', _verified: true }

const operationReq = (stored: unknown = holder) =>
  ({
    context: {},
    headers: new Headers(),
    payload: { db: { findOne: () => Promise.resolve(stored) } },
    payloadAPI: 'local',
    t: (key: string) => key,
  }) as unknown as PayloadRequest

const runOperation = async (
  operation: string,
  data: Record<string, unknown>,
  req = operationReq(),
) => {
  let args: unknown = { data }
  for (const hook of beforeOperation) {
    args = await hook({ args, collection: Users, context: {}, operation, req } as never)
  }
  return { args: args as { data: Record<string, unknown> }, req }
}

const validate = (data: Record<string, unknown>, originalDoc: unknown = holder) =>
  Promise.resolve().then(() =>
    Promise.all(
      beforeValidate.map((hook) =>
        hook({ data, originalDoc, operation: 'update', req: { context: {}, user: null } } as never),
      ),
    ),
  )

describe('a password, wherever it is set or typed', () => {
  it('is normalised before Payload reads it, so two spellings of one password are one', async () => {
    const decomposed = 'café society at dawn'
    for (const operation of ['create', 'update', 'login']) {
      const { args } = await runOperation(operation, { password: decomposed })
      expect(args.data['password']).toBe('café society at dawn')
    }
  })

  it('is refused with its reason when it is built from the address on the row', async () => {
    await expect(validate({ password: 'popescu-1990!' })).rejects.toMatchObject({
      status: 400,
      message: expect.stringMatching(/email address/),
    })
  })

  it('passes when it is strong', async () => {
    await expect(validate({ password: 'a quiet ledger by the sea' })).resolves.toBeDefined()
  })

  it('is checked on a reset against the address the link belongs to', async () => {
    await expect(
      runOperation('resetPassword', { token: 'reset-token', password: 'ana.popescu2026' }),
    ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/email address/) })

    const { req } = await runOperation('resetPassword', {
      token: 'reset-token',
      password: 'a quiet ledger by the sea',
    })
    expect(req.context[RESETTING_PASSWORD]).toBe(true)
  })
})
