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
  requestId: '11111111-1111-4111-8111-111111111111',
}

const SAVED = { ...ENTRY, id: 9, changesHolding: true }

/** A ledger that refuses the write and holds `stored` under the request's id. */
const refusing = (stored: readonly Record<string, unknown>[]): CmsReader => ({
  fetch: () =>
    Promise.resolve(Response.json({ errors: [{ message: 'refused' }] }, { status: 400 })),
  read: () => Promise.resolve({ docs: stored }),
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

  it('passes on the refusal when nothing was saved', async () => {
    const read = await recordOnce(refusing([]), ENTRY)
    expect(read.ok ? '' : read.failure.message).toBe('refused')
  })
})
