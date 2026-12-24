import { describe, expect, it } from 'vitest'
import type { CmsReader } from '../app/lib/cms-read.server'
import { recordOnce } from '../app/lib/transactions.server'

const ENTRY = {
  holding: 4,
  type: 'buy',
  date: '2026-12-10T00:00:00.000Z',
  quantity: 5,
  amount: 500,
  currency: 'EUR',
  changesHolding: true,
  notes: null,
  requestId: '11111111-1111-4111-8111-111111111111',
}

const SAVED = { ...ENTRY, id: 9, createdAt: '2026-12-10T09:00:00.100Z' }

/** A ledger that refuses the write and holds `stored` under the request's id. */
const refusing = (
  stored: readonly Record<string, unknown>[],
  updatedAt = '2026-12-10T09:00:00.200Z',
): CmsReader => ({
  fetch: () =>
    Promise.resolve(Response.json({ errors: [{ message: 'refused' }] }, { status: 400 })),
  read: (path) =>
    Promise.resolve(path.startsWith('/api/holdings/4') ? { id: 4, updatedAt } : { docs: stored }),
  readMaybe: () => Promise.resolve(null),
})

describe('recording a transaction once', () => {
  it('finds the entry a first try saved when only its answer was lost', async () => {
    expect(await recordOnce(refusing([SAVED]), ENTRY)).toEqual({
      ok: true,
      value: { holding: 4, id: 9 },
    })
  })

  it('refuses other figures from a form that was already saved', async () => {
    const read = await recordOnce(refusing([SAVED]), { ...ENTRY, quantity: 6 })
    expect(read.ok ? '' : read.failure.message).toContain('already saved once')
  })

  it('does not call a trade saved while its holding has not taken it', async () => {
    const read = await recordOnce(refusing([SAVED], '2026-12-10T08:00:00.000Z'), ENTRY)
    expect(read.ok ? '' : read.failure.message).toContain('its holding has not changed yet')
  })

  it('refuses a different answer to whether the holding includes it', async () => {
    const read = await recordOnce(refusing([SAVED]), { ...ENTRY, changesHolding: false })
    expect(read.ok ? '' : read.failure.message).toContain('already saved once')
  })

  it('passes on the refusal when nothing was saved', async () => {
    const read = await recordOnce(refusing([]), ENTRY)
    expect(read.ok ? '' : read.failure.message).toBe('refused')
  })
})
