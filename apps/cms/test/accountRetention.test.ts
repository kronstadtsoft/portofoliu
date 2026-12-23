import type { PayloadRequest } from 'payload'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { purgeExpiredAccounts } from '../src/hooks/accountRetention'
import { realPayload } from './fakes/payloadConfig'

const NOW = new Date('2026-10-17T12:00:00.000Z')

const AGENT = { id: 900, collection: 'users', role: 'agent', status: 'active' }

// The real data layer, so the database evaluates the conditions that select the accounts.
const { payload, sqlite } = await realPayload()

interface Row {
  readonly role?: string
  readonly status?: string
  readonly verified?: 0 | 1 | null
  readonly createdAt?: string
  readonly suspendedAt?: string | null
}

const LONG_AGO = '2020-01-01T00:00:00.000Z'

const seed = (name: string, row: Row): void => {
  const { role = 'member', status = 'active', verified = 1, suspendedAt = null } = row
  const createdAt = row.createdAt ?? LONG_AGO
  sqlite
    .prepare(
      `INSERT INTO users (name, email, role, status, plan, _verified, suspended_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'free', ?, ?, ?, ?)`,
    )
    .run(name, `${name}@example.invalid`, role, status, verified, suspendedAt, createdAt, createdAt)
}

const idOf = (name: string): number =>
  Number(sqlite.prepare('SELECT id FROM users WHERE name = ?').get(name)?.['id'])

const names = (): string[] =>
  sqlite
    .prepare('SELECT name FROM users ORDER BY id')
    .all()
    .map((row) => String(row['name']))

const purge = async (): Promise<Record<string, unknown>> => {
  const response = await purgeExpiredAccounts.handler({
    context: {},
    payload,
    user: AGENT,
  } as unknown as PayloadRequest)
  return { status: response.status, ...((await response.json()) as object) }
}

afterAll(async () => {
  await payload.destroy()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  sqlite.exec('DELETE FROM users')
})

describe('which signups the daily purge removes', () => {
  const JUST_OVER = '2026-10-10T11:59:59.999Z'
  const JUST_UNDER = '2026-10-10T12:00:00.001Z'

  it('takes a never-confirmed member once seven days have passed, and nobody else', async () => {
    seed('unconfirmed-over', { verified: 0, createdAt: JUST_OVER })
    seed('unconfirmed-unset-over', { verified: null, createdAt: JUST_OVER })
    seed('unconfirmed-under', { verified: 0, createdAt: JUST_UNDER })
    seed('unconfirmed-at-limit', { verified: 0, createdAt: '2026-10-10T12:00:00.000Z' })
    seed('confirmed-over', { verified: 1, createdAt: JUST_OVER })
    seed('confirmed-years-ago', { verified: 1 })
    seed('unconfirmed-owner', { role: 'owner', verified: 0 })
    seed('unconfirmed-agent', { role: 'agent', verified: 0 })

    expect(await purge()).toEqual({
      status: 200,
      unconfirmed: 2,
      erased: [],
      failed: [],
      remaining: 0,
    })
    expect(names()).toEqual([
      'unconfirmed-under',
      'unconfirmed-at-limit',
      'confirmed-over',
      'confirmed-years-ago',
      'unconfirmed-owner',
      'unconfirmed-agent',
    ])
  })
})

describe('which suspended accounts the daily purge erases', () => {
  const JUST_OVER = '2025-10-17T11:59:59.999Z'
  const JUST_UNDER = '2025-10-17T12:00:00.001Z'
  const suspended = { status: 'suspended' } as const

  it('takes a member suspended for more than twelve months, and nobody else', async () => {
    seed('suspended-over', { ...suspended, suspendedAt: JUST_OVER })
    seed('suspended-under', { ...suspended, suspendedAt: JUST_UNDER })
    seed('suspended-at-limit', { ...suspended, suspendedAt: '2025-10-17T12:00:00.000Z' })
    seed('suspended-yesterday', { ...suspended, suspendedAt: '2026-10-16T12:00:00.000Z' })
    seed('suspended-without-a-date', suspended)
    seed('active-with-an-old-date', { suspendedAt: JUST_OVER })
    seed('suspended-owner', { ...suspended, role: 'owner', suspendedAt: JUST_OVER })
    seed('suspended-agent', { ...suspended, role: 'agent', suspendedAt: JUST_OVER })
    const over = idOf('suspended-over')

    expect(await purge()).toEqual({
      status: 200,
      unconfirmed: 0,
      erased: [over],
      failed: [],
      remaining: 0,
    })
    expect(names()).toEqual([
      'suspended-under',
      'suspended-at-limit',
      'suspended-yesterday',
      'suspended-without-a-date',
      'active-with-an-old-date',
      'suspended-owner',
      'suspended-agent',
    ])
  })

  it('erases ten in one call and leaves the rest for the next', async () => {
    for (let n = 1; n <= 12; n += 1) {
      seed(`suspended-${n}`, { ...suspended, suspendedAt: JUST_OVER })
    }

    expect(await purge()).toMatchObject({ failed: [], remaining: 2 })
    expect(names()).toHaveLength(2)
    expect(await purge()).toMatchObject({ failed: [], remaining: 0 })
    expect(names()).toEqual([])
  })
})
