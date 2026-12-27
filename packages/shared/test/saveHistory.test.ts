import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_ENTRIES_PER_CALL, type NewEntry, type PartAnswer, saveHistory } from '../src'

const ENTRIES: readonly NewEntry[] = Array.from({ length: MAX_ENTRIES_PER_CALL * 3 }, (_, at) => ({
  at,
  holdingId: 4,
  type: 'dividend',
  day: '2026-08-01',
  quantity: null,
  amount: 10,
  fee: 0,
  currency: 'EUR',
}))

const saved = (part: readonly Record<string, unknown>[]): PartAnswer => ({
  outcomes: part.map(({ requestId }) => ({ requestId: String(requestId) })),
})

afterEach(() => {
  vi.useRealTimers()
})

describe('saveHistory', () => {
  it('saves every part, and names each row after the preview it was agreed on', async () => {
    const post = vi.fn((part: readonly Record<string, unknown>[]) => Promise.resolve(saved(part)))

    expect(await saveHistory('plan', ENTRIES, post)).toEqual(new Map())
    expect(post).toHaveBeenCalledTimes(3)
    expect(post.mock.calls[1]?.[0][0]).toMatchObject({
      requestId: `plan:${MAX_ENTRIES_PER_CALL}`,
      holding: 4,
      date: '2026-08-01T00:00:00.000Z',
    })
  })

  it('leaves the rest for later after a part without an answer', async () => {
    const post = vi
      .fn<(part: readonly Record<string, unknown>[]) => Promise<PartAnswer>>()
      .mockImplementationOnce((part) => Promise.resolve(saved(part)))
      .mockResolvedValueOnce({ refusal: 'Busy.' })
    const unsaved = await saveHistory('plan', ENTRIES, post)

    expect(post).toHaveBeenCalledTimes(2)
    expect(unsaved.size).toBe(MAX_ENTRIES_PER_CALL * 2)
    expect(unsaved.get(MAX_ENTRIES_PER_CALL)).toEqual({ asked: true, message: 'Busy.' })
    expect(unsaved.get(MAX_ENTRIES_PER_CALL * 2)).toEqual({ asked: false, message: null })
  })

  it('stops asking when the time is over', async () => {
    vi.useFakeTimers()
    const post = vi.fn((part: readonly Record<string, unknown>[]) => {
      vi.advanceTimersByTime(26_000)
      return Promise.resolve(saved(part))
    })
    const unsaved = await saveHistory('plan', ENTRIES, post)

    expect(post).toHaveBeenCalledTimes(1)
    expect(unsaved.size).toBe(MAX_ENTRIES_PER_CALL * 2)
  })
})
