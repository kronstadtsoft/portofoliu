import type { Endpoint, PayloadRequest } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PriceFetchLog } from '../src/collections/PriceFetchLog'
import { createFakePayload, type OwnedRow } from './fakes/payload'

type Actor = Parameters<typeof createFakePayload>[1]

const agent = { id: 1, role: 'agent', status: 'active' } as Actor

const owner = { id: 2, role: 'owner', status: 'active' } as Actor

const NOW = new Date('2026-10-16T12:00:00.000Z')

const logRow = (id: number, at: string): OwnedRow => ({
  id,
  owner: 0,
  collection: 'price-fetch-log',
  at,
})

const prune = (PriceFetchLog.endpoints || [])[0] as Endpoint

const run = async (rows: readonly OwnedRow[], actor: Actor) => {
  const fake = createFakePayload(rows, actor)
  const response = await prune.handler(fake.req as PayloadRequest)

  return { body: (await response.json()) as Record<string, unknown>, fake, status: response.status }
}

describe('pruning the price fetch log', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('deletes rows older than ninety days and keeps the rest', async () => {
    const { body, fake } = await run(
      [
        logRow(1, '2026-07-01T00:00:00.000Z'),
        logRow(2, '2026-07-18T11:59:59.000Z'),
        logRow(3, '2026-07-18T12:00:01.000Z'),
        logRow(4, '2026-10-15T00:00:00.000Z'),
      ],
      agent,
    )

    expect(fake.surviving().map((row) => row.id)).toEqual([3, 4])
    expect(body).toEqual({ before: '2026-07-18T12:00:00.000Z', deleted: 2 })
  })

  it('answers only the machine identity, the owner included', async () => {
    const { fake, status } = await run([logRow(1, '2026-01-01T00:00:00.000Z')], owner)

    expect(status).toBe(403)
    expect(fake.surviving()).toHaveLength(1)
  })
})
