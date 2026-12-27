import type {
  CollectionAfterChangeHook,
  CollectionAfterOperationHook,
  CollectionBeforeValidateHook,
  PayloadRequest,
} from 'payload'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const revoked: string[] = []

const mcp: { reachable: boolean } = { reachable: true }

const env = {
  MCP: {
    revokeUserGrants: (userId: string) => {
      if (!mcp.reachable) {
        return Promise.reject(new Error('the MCP worker did not answer'))
      }
      revoked.push(userId)
      return Promise.resolve()
    },
  },
}

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env }) }))

const { changePassword, DISCONNECTED_UNFINISHED_MESSAGE } = await import(
  '../src/auth/changePassword'
)
const { RESETTING_PASSWORD } = await import('../src/auth/passwordContext')
const { endAccessOnReset, noticeOfChange, noticeOfReset } = await import(
  '../src/auth/passwordRules'
)
const { HELD_PASSWORD, STORED_PASSWORD } = await import('./fakes/password')

const BOB = 2

const member = { id: BOB, email: 'bob@qa.portofoliu.app', role: 'member', status: 'active' }

const STRONG = 'a quiet ledger by the harbour'

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

const writes: { fail: boolean } = { fail: false }

const fakePayload = (journal: string[], texts: string[]) => ({
  db: {
    deleteMany: ({ collection }: { collection: string }) => {
      journal.push(`deleteMany:${collection}`)
      return Promise.resolve()
    },
    findOne: () => Promise.resolve({ ...member, ...STORED_PASSWORD }),
    updateOne: ({ collection }: { collection: string }) => {
      journal.push(`updateOne:${collection}`)
      return Promise.resolve(null)
    },
  },
  logger: { error: () => undefined },
  sendEmail: (message: { text?: string }) => {
    texts.push(message.text ?? '')
    return Promise.resolve()
  },
  // The confirmation is sent by the save's afterChange hook, once the row is written.
  update: ({
    context,
    data,
    req,
  }: {
    context: Record<string, unknown>
    data: Record<string, unknown>
    req: PayloadRequest
  }) => {
    journal.push(`update:password=${String('password' in data)}`)
    if (writes.fail) {
      return Promise.reject(new Error('D1 is unavailable'))
    }
    Object.assign(req.context, context)
    return noticeOfChange({
      doc: { ...member, ...data },
      req,
    } as unknown as Parameters<CollectionAfterChangeHook>[0])
  },
})

const change = async (body: Record<string, unknown>) => {
  const journal: string[] = []
  const texts: string[] = []
  const text = JSON.stringify({
    currentPassword: HELD_PASSWORD,
    newPassword: STRONG,
    disconnect: true,
    ...body,
  })
  const req = {
    body: text,
    context: {},
    headers: new Headers({ 'Content-Type': 'application/json' }),
    method: 'POST',
    payload: fakePayload(journal, texts),
    text: () => Promise.resolve(text),
    user: { ...member, collection: 'users' },
  } as unknown as PayloadRequest
  const response = (await changePassword.handler(req)) as Response
  await settled()
  return {
    body: (await response.json()) as Record<string, unknown>,
    journal,
    status: response.status,
    texts,
  }
}

const reset = async () => {
  const journal: string[] = []
  const texts: string[] = []
  const req = { context: { [RESETTING_PASSWORD]: true }, payload: fakePayload(journal, texts) }
  await endAccessOnReset({
    data: { ...member },
    operation: 'update',
    req,
  } as unknown as Parameters<CollectionBeforeValidateHook>[0])
  const result = (await noticeOfReset({
    operation: 'resetPassword',
    req,
    result: { token: 'jwt', user: member },
  } as unknown as Parameters<CollectionAfterOperationHook>[0])) as Record<string, unknown>
  await settled()
  return { result, texts }
}

beforeEach(() => {
  revoked.length = 0
  mcp.reachable = true
  writes.fail = false
})

describe('changing the password with every connection ended', () => {
  it('ends the keys and connections before the new password is written', async () => {
    const { body, journal } = await change({})

    expect(journal).toEqual([
      'deleteMany:api-keys',
      'deleteMany:calendar-links',
      'deleteMany:push-devices',
      'updateOne:users',
      'update:password=true',
    ])
    expect(revoked).toEqual([String(BOB)])
    expect(body).toEqual({ ok: true, access: 'ended' })
  })

  it('says the connections are still standing when the MCP worker cannot end them', async () => {
    mcp.reachable = false

    const { body, texts } = await change({})

    expect(body).toEqual({ ok: true, access: 'keys-only' })
    expect(texts[0]).toContain('could not be closed just now')
    expect(texts[0]).not.toContain(
      'every assistant connection, API key and calendar link was removed',
    )
  })

  it('says everything was kept when the member chose to keep it', async () => {
    const { body, journal, texts } = await change({ disconnect: false })

    expect(body).toEqual({ ok: true, access: 'kept' })
    expect(journal).toEqual(['deleteMany:push-devices', 'update:password=true'])
    expect(texts[0]).toContain('Assistant connections, API keys and the calendar link were kept.')
  })
})

describe('a password change that does not finish after access ended', () => {
  it('says the keys and connections are gone and which password to try', async () => {
    writes.fail = true

    const { body, journal, status, texts } = await change({})

    expect(status).toBe(500)
    expect(body).toEqual({ errors: [{ message: DISCONNECTED_UNFINISHED_MESSAGE }] })
    expect(journal).toEqual([
      'deleteMany:api-keys',
      'deleteMany:calendar-links',
      'deleteMany:push-devices',
      'updateOne:users',
      'update:password=true',
    ])
    expect(texts).toEqual([])
  })

  it('lets the failure through as it is when nothing was ended first', async () => {
    writes.fail = true

    await expect(change({ disconnect: false })).rejects.toThrow('D1 is unavailable')
  })
})

describe('a reset whose connections could not be ended', () => {
  it('tells the member, and tells apps/web, which confirmation is true', async () => {
    const ended = await reset()
    mcp.reachable = false
    const standing = await reset()

    expect(ended.result).toMatchObject({ access: 'ended', token: 'jwt' })
    expect(ended.texts[0]).toContain(
      'every assistant connection, API key and calendar link was removed',
    )
    expect(standing.result).toMatchObject({ access: 'keys-only', token: 'jwt' })
    expect(standing.texts[0]).toContain('could not be closed just now')
  })
})
