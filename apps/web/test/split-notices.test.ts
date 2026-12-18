import { describe, expect, it } from 'vitest'
import type { HoldingDoc } from '../app/lib/cms-docs.server'
import { ratioLabel, splitAnswer, splitNotices } from '../app/lib/split-notices'

const SPLIT_AT = '2026-06-10T13:30:00.000Z'

const holding = (overrides: Partial<HoldingDoc> = {}): HoldingDoc => ({
  id: 7,
  name: 'Nvidia',
  accountId: null,
  kind: 'stock',
  valuation: 'price-feed',
  lifecycle: 'active',
  symbol: 'NVDA',
  unitMultiplier: null,
  quantity: 5,
  costBasis: null,
  manualValue: null,
  manualValueAsOf: null,
  closedAt: null,
  createdAt: '2026-01-02T09:00:00.000Z',
  updatedAt: '2026-01-02T09:00:00.000Z',
  splitDecisions: {},
  ...overrides,
})

const splits = new Map([['NVDA', { at: SPLIT_AT, ratio: 10 }]])

describe('splitNotices', () => {
  it('asks about a split of a holding recorded before it', () => {
    expect(splitNotices([holding()], splits, 'Europe/Bucharest')).toEqual([
      {
        holdingId: 7,
        name: 'Nvidia',
        symbol: 'NVDA',
        splitAt: SPLIT_AT,
        day: '10 Jun 2026',
        ratio: '10-for-1',
        quantity: '5',
        adjusted: '50',
        applied: false,
      },
    ])
  })

  it('says nothing to a holding recorded after the split, closed, or answered with keep', () => {
    expect(
      splitNotices(
        [
          holding({ createdAt: '2026-06-11T09:00:00.000Z' }),
          holding({ closedAt: '2026-05-01T00:00:00.000Z' }),
          holding({ splitDecisions: { [SPLIT_AT]: 'kept' } }),
          holding({ symbol: 'AAPL' }),
        ],
        splits,
        'UTC',
      ),
    ).toEqual([])
  })

  it('keeps a line with the way back once the quantity was adjusted', () => {
    const [notice] = splitNotices(
      [holding({ quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } })],
      splits,
      'UTC',
    )
    expect(notice).toMatchObject({ applied: true, quantity: '5', adjusted: '50' })
  })
})

describe('splitAnswer', () => {
  const split = { at: SPLIT_AT, ratio: 10 }

  it('multiplies the quantity once and records it, and undo divides it back', () => {
    const applied = splitAnswer(holding(), split, SPLIT_AT, 'split-apply')
    expect(applied).toEqual({ quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } })

    const adjusted = holding({ quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } })
    expect(splitAnswer(adjusted, split, SPLIT_AT, 'split-apply')).toBeNull()
    expect(splitAnswer(adjusted, split, SPLIT_AT, 'split-undo')).toEqual({
      quantity: 5,
      splitDecisions: {},
    })
  })

  it('records keep without touching the quantity', () => {
    expect(splitAnswer(holding(), split, SPLIT_AT, 'split-keep')).toEqual({
      quantity: 5,
      splitDecisions: { [SPLIT_AT]: 'kept' },
    })
  })

  it('refuses an answer to a split that is not the one the price carries', () => {
    expect(splitAnswer(holding(), split, '2025-01-01T00:00:00.000Z', 'split-apply')).toBeNull()
    expect(splitAnswer(holding(), undefined, SPLIT_AT, 'split-apply')).toBeNull()
    expect(splitAnswer(holding(), split, SPLIT_AT, 'split-undo')).toBeNull()
  })
})

describe('ratioLabel', () => {
  it('names forward and reverse splits the way they are announced', () => {
    expect(ratioLabel(10)).toBe('10-for-1')
    expect(ratioLabel(1.5)).toBe('1.5-for-1')
    expect(ratioLabel(0.25)).toBe('1-for-4')
  })
})
