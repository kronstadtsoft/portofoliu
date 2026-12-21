import { describe, expect, it } from 'vitest'
import { isSplitSuppressed } from '../src/splitJumps'

const SPLIT_AT = '2026-08-03T13:30:00.000Z'

const PRE_SPLIT_CLOSE = '2026-08-02T20:00:00.000Z'

const POST_SPLIT_PREV = '2026-08-03T14:00:00.000Z'

const PRE_SPLIT_PREV = '2026-08-02T20:00:00.000Z'

describe('isSplitSuppressed', () => {
  it('suppresses day-move alerts when either close or previous predates the split', () => {
    expect(
      isSplitSuppressed('day-move-exceeds-pct', SPLIT_AT, POST_SPLIT_PREV, PRE_SPLIT_CLOSE),
    ).toBe(true)
    expect(
      isSplitSuppressed('day-move-exceeds-pct', SPLIT_AT, PRE_SPLIT_PREV, POST_SPLIT_PREV),
    ).toBe(true)
  })

  it('does NOT suppress threshold or buy-zone alerts solely because a pre-split close exists', () => {
    expect(isSplitSuppressed('crosses-above', SPLIT_AT, POST_SPLIT_PREV, PRE_SPLIT_CLOSE)).toBe(
      false,
    )
    expect(isSplitSuppressed('crosses-below', SPLIT_AT, POST_SPLIT_PREV, PRE_SPLIT_CLOSE)).toBe(
      false,
    )
    expect(isSplitSuppressed('enters-buy-zone', SPLIT_AT, POST_SPLIT_PREV, PRE_SPLIT_CLOSE)).toBe(
      false,
    )
  })

  it('suppresses threshold and buy-zone alerts when their own previous baseline predates the split', () => {
    expect(isSplitSuppressed('crosses-above', SPLIT_AT, PRE_SPLIT_PREV, null)).toBe(true)
    expect(isSplitSuppressed('crosses-below', SPLIT_AT, PRE_SPLIT_PREV, null)).toBe(true)
    expect(isSplitSuppressed('enters-buy-zone', SPLIT_AT, PRE_SPLIT_PREV, null)).toBe(true)
  })

  it('lets every rule compare once its relevant baselines are after the split', () => {
    expect(
      isSplitSuppressed(
        'day-move-exceeds-pct',
        '2026-08-01T13:30:00.000Z',
        POST_SPLIT_PREV,
        PRE_SPLIT_CLOSE,
      ),
    ).toBe(false)
    expect(isSplitSuppressed('crosses-above', undefined, PRE_SPLIT_PREV, PRE_SPLIT_CLOSE)).toBe(
      false,
    )
  })
})
