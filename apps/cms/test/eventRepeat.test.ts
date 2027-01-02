import type { PayloadRequest } from 'payload'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addNextRepeat } from '../src/hooks/eventRepeat'

const nextAfterDone = async (now: string, timeZone: string) => {
  vi.setSystemTime(new Date(now))
  const create = vi.fn(() => Promise.resolve({}))
  const find = vi.fn(({ collection }: { collection: string }) =>
    Promise.resolve({ docs: collection === 'user-settings' ? [{ timeZone }] : [] }),
  )
  const doc = {
    id: 7,
    owner: 2,
    title: 'Review',
    type: 'review',
    date: '2026-12-01T00:00:00.000Z',
    repeats: 'monthly',
    done: true,
  }
  await addNextRepeat({
    doc,
    operation: 'update',
    previousDoc: { ...doc, done: false },
    req: { payload: { create, find, logger: { error: vi.fn() } } } as unknown as PayloadRequest,
  } as unknown as Parameters<typeof addNextRepeat>[0])
  return create.mock.calls[0] as unknown as [{ data: { date: string } }]
}

describe('the next of a repeating event', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('comes after today where the member is, not in UTC', async () => {
    vi.useFakeTimers()
    const [inBucharest] = await nextAfterDone('2026-12-31T22:30:00.000Z', 'Europe/Bucharest')
    expect(inBucharest.data.date).toBe('2027-02-01T00:00:00.000Z')
    const [inLondon] = await nextAfterDone('2026-12-31T22:30:00.000Z', 'Europe/London')
    expect(inLondon.data.date).toBe('2027-01-01T00:00:00.000Z')
  })
})
