import type { PayloadRequest } from 'payload'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeBucket, type FakeBucket } from './fakes/bucket'
import { HELD_PASSWORD, STORED_PASSWORD } from './fakes/password'

let ledgerBucket: FakeBucket = createFakeBucket()
let filesBucket: FakeBucket = createFakeBucket()
const revokedGrants: string[] = []

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({
    env: {
      ERASURE_LEDGER: ledgerBucket.bucket,
      MCP: {
        revokeUserGrants: (userId: string) => {
          revokedGrants.push(userId)
          return Promise.resolve()
        },
      },
      R2: filesBucket.bucket,
      PASSWORD_CHECK_LIMITER: { limit: () => Promise.resolve({ success: true }) },
    },
  }),
}))

const { deleteMembership } = await import('../src/auth/deleteMembership')
const { purgeExpiredAccounts } = await import('../src/hooks/accountRetention')
const { replayErasures } = await import('../src/hooks/erasureLedger')
const { realPayload } = await import('./fakes/payloadConfig')

const { payload, sqlite } = await realPayload()

const AGENT = { id: 900, collection: 'users', role: 'agent', status: 'active' }
const MEMBER_ID = 2
const OTHER_ID = 3
const CREATED_AT = '2026-01-15T10:00:00.000Z'
const SUSPENDED_AT = '2024-01-15T10:00:00.000Z'

interface SentEmail {
  readonly to: string
  readonly subject: string
}

const sent: SentEmail[] = []

vi.spyOn(payload, 'sendEmail').mockImplementation((message) => {
  sent.push({ to: String(message['to']), subject: String(message['subject']) })
  return Promise.resolve()
})
const errorLog = vi.spyOn(payload.logger, 'error')

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

const seedMemberWithData = (options: {
  readonly id: number
  readonly email: string
  readonly status?: 'active' | 'suspended'
  readonly createdAt?: string
  readonly suspendedAt?: string | null
  readonly tokenHash: string
}): void => {
  const createdAt = options.createdAt ?? CREATED_AT
  sqlite
    .prepare(
      `INSERT INTO users
         (id, name, email, role, status, plan, _verified, has_password, hash, salt,
          suspended_at, created_at, updated_at)
       VALUES (?, ?, ?, 'member', ?, 'free', 1, 1, ?, ?, ?, ?, ?)`,
    )
    .run(
      options.id,
      `Member ${options.id}`,
      options.email,
      options.status ?? 'active',
      STORED_PASSWORD.hash,
      STORED_PASSWORD.salt,
      options.suspendedAt ?? null,
      createdAt,
      createdAt,
    )
  sqlite
    .prepare(
      `INSERT INTO calendar_links (owner_id, token_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
    )
    .run(options.id, options.tokenHash, createdAt, createdAt)
  sqlite
    .prepare(
      `INSERT INTO holdings (owner_id, name, kind, valuation, lifecycle, quantity, created_at, updated_at)
       VALUES (?, ?, 'cash', 'manual', 'active', 1, ?, ?)`,
    )
    .run(options.id, `Cash ${options.id}`, createdAt, createdAt)
}

const countRows = (table: 'users' | 'calendar_links' | 'holdings', ownerId?: number): number => {
  if (ownerId === undefined) {
    const row = sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }
    return Number(row.count)
  }
  const column = table === 'users' ? 'id' : 'owner_id'
  const row = sqlite
    .prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${column} = ?`)
    .get(ownerId) as { count: number }
  return Number(row.count)
}

afterAll(async () => {
  await payload.destroy()
  vi.unstubAllEnvs()
})

beforeEach(() => {
  sent.length = 0
  revokedGrants.length = 0
  errorLog.mockClear()
  ledgerBucket = createFakeBucket()
  filesBucket = createFakeBucket()
  sqlite.exec('DELETE FROM calendar_links')
  sqlite.exec('DELETE FROM _holdings_v')
  sqlite.exec('DELETE FROM holdings')
  sqlite.exec('DELETE FROM users_sessions')
  sqlite.exec('DELETE FROM users')
})

describe('erasure replay and retention farewell idempotency on real Payload SQLite', () => {
  it('mails once on interactive deletion, then erases resurrected rows and calendar links silently on replay', async () => {
    seedMemberWithData({ id: MEMBER_ID, email: 'ada@qa.portofoliu.app', tokenHash: 'hash-ada-1' })
    seedMemberWithData({ id: OTHER_ID, email: 'bob@qa.portofoliu.app', tokenHash: 'hash-bob-1' })

    const holder = {
      ...(await payload.findByID({ collection: 'users', id: MEMBER_ID, overrideAccess: true })),
      collection: 'users',
    }
    const body = JSON.stringify({ currentPassword: HELD_PASSWORD })
    const deleteResponse = (await deleteMembership.handler({
      body,
      context: {},
      headers: new Headers({ 'Content-Type': 'application/json' }),
      method: 'POST',
      payload,
      text: () => Promise.resolve(body),
      user: holder,
    } as unknown as PayloadRequest)) as Response
    await settled()

    expect(deleteResponse.status).toBe(200)
    // Total counts (not just WHERE owner_id = MEMBER_ID) prove rows were deleted rather than
    // orphaned with owner_id = NULL via ON DELETE SET NULL.
    expect(countRows('users')).toBe(1)
    expect(countRows('calendar_links')).toBe(1)
    expect(countRows('holdings')).toBe(1)
    expect(countRows('users', MEMBER_ID)).toBe(0)
    expect(countRows('calendar_links', MEMBER_ID)).toBe(0)
    expect(countRows('holdings', MEMBER_ID)).toBe(0)
    expect(ledgerBucket.keys()).toEqual([`erasures/${MEMBER_ID}/${CREATED_AT}`])
    expect(sent).toEqual([
      { to: 'ada@qa.portofoliu.app', subject: 'Your Portofoliu membership was deleted' },
    ])

    // Simulate restoring an older backup that brings the erased member and calendar link back.
    sent.length = 0
    seedMemberWithData({ id: MEMBER_ID, email: 'ada@qa.portofoliu.app', tokenHash: 'hash-ada-2' })
    expect(countRows('calendar_links', MEMBER_ID)).toBe(1)

    const replay = replayErasures(() => ledgerBucket.bucket)
    const firstReplay = await replay.handler({
      context: {},
      payload,
      user: AGENT,
    } as unknown as PayloadRequest)
    await settled()

    expect(firstReplay.status).toBe(200)
    expect(await firstReplay.json()).toEqual({
      checked: 1,
      erased: [MEMBER_ID],
      failed: [],
      remaining: 0,
    })
    expect(countRows('users')).toBe(1)
    expect(countRows('calendar_links')).toBe(1)
    expect(countRows('holdings')).toBe(1)
    expect(countRows('users', MEMBER_ID)).toBe(0)
    expect(countRows('calendar_links', MEMBER_ID)).toBe(0)
    expect(countRows('holdings', MEMBER_ID)).toBe(0)
    expect(revokedGrants).toEqual([String(MEMBER_ID), String(MEMBER_ID)])
    expect(sent).toEqual([])

    // Unrelated tenant data must remain untouched.
    expect(countRows('users', OTHER_ID)).toBe(1)
    expect(countRows('calendar_links', OTHER_ID)).toBe(1)
    expect(countRows('holdings', OTHER_ID)).toBe(1)

    // Replaying again is idempotent and stays silent.
    const secondReplay = await replay.handler({
      context: {},
      payload,
      user: AGENT,
    } as unknown as PayloadRequest)
    await settled()

    expect(secondReplay.status).toBe(200)
    expect(await secondReplay.json()).toEqual({
      checked: 1,
      erased: [],
      failed: [],
      remaining: 0,
    })
    expect(sent).toEqual([])
  })

  it('erases long-suspended accounts and their calendar links without sending a farewell email', async () => {
    seedMemberWithData({
      id: MEMBER_ID,
      email: 'old.suspended@qa.portofoliu.app',
      status: 'suspended',
      suspendedAt: SUSPENDED_AT,
      tokenHash: 'hash-suspended-1',
    })

    const response = await purgeExpiredAccounts.handler({
      context: {},
      payload,
      user: AGENT,
    } as unknown as PayloadRequest)
    await settled()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      unconfirmed: 0,
      erased: [MEMBER_ID],
      failed: [],
      remaining: 0,
    })
    expect(countRows('users')).toBe(0)
    expect(countRows('calendar_links')).toBe(0)
    expect(countRows('holdings')).toBe(0)
    expect(revokedGrants).toEqual([String(MEMBER_ID)])
    expect(sent).toEqual([])
    expect(errorLog).not.toHaveBeenCalled()
  })
})
