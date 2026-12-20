import { describe, expect, it } from 'vitest'
import type { HoldingDoc, HoldingVersionRow } from '../app/lib/cms-docs.server'
import {
  inspectAppliedSplit,
  ratioLabel,
  resolveSplitAnswer,
  splitAnswer,
  splitNotices,
} from '../app/lib/split-notices'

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
        undoable: true,
      },
    ])
  })

  it('says nothing to a holding recorded after the split, closed, delisted, or answered with keep', () => {
    expect(
      splitNotices(
        [
          holding({ createdAt: '2026-06-11T09:00:00.000Z' }),
          holding({ closedAt: '2026-05-01T00:00:00.000Z' }),
          holding({ lifecycle: 'delisted' }),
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
    expect(notice).toMatchObject({ applied: true, undoable: true, quantity: '5', adjusted: '50' })
  })

  it('marks an applied split as not undoable when the user later edited quantity', () => {
    const versions = new Map<number, readonly HoldingVersionRow[]>([
      [
        7,
        [
          { quantity: 60, splitDecisions: { [SPLIT_AT]: 'applied' } },
          { quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } },
          { quantity: 5, splitDecisions: {} },
        ],
      ],
    ])
    const [notice] = splitNotices(
      [holding({ quantity: 60, splitDecisions: { [SPLIT_AT]: 'applied' } })],
      splits,
      'UTC',
      versions,
    )
    expect(notice).toMatchObject({ applied: true, undoable: false })
  })
})

describe('splitAnswer and resolveSplitAnswer', () => {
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

  it('rounds apply and undo quantities cleanly to avoid IEEE-754 drift', () => {
    const fractional = { at: SPLIT_AT, ratio: 0.3 }
    const applied = splitAnswer(holding({ quantity: 7 }), fractional, SPLIT_AT, 'split-apply')
    expect(applied).toEqual({ quantity: 2.1, splitDecisions: { [SPLIT_AT]: 'applied' } })

    const undone = splitAnswer(
      holding({ quantity: 2.1, splitDecisions: { [SPLIT_AT]: 'applied' } }),
      fractional,
      SPLIT_AT,
      'split-undo',
    )
    expect(undone).toEqual({ quantity: 7, splitDecisions: {} })
  })

  it('refuses undo when quantity was edited after the split was applied, and restores exact pre-split quantity when unchanged', () => {
    const unchangedVersions: readonly HoldingVersionRow[] = [
      { quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } },
      { quantity: 5, splitDecisions: {} },
    ]
    expect(inspectAppliedSplit(50, SPLIT_AT, unchangedVersions)).toEqual({
      kind: 'safe',
      restoreQuantity: 5,
    })
    expect(
      resolveSplitAnswer(
        holding({ quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } }),
        split,
        SPLIT_AT,
        'split-undo',
        unchangedVersions,
      ),
    ).toEqual({ ok: true, quantity: 5, splitDecisions: {} })

    const editedVersions: readonly HoldingVersionRow[] = [
      { quantity: 60, splitDecisions: { [SPLIT_AT]: 'applied' } },
      { quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } },
      { quantity: 5, splitDecisions: {} },
    ]
    expect(inspectAppliedSplit(60, SPLIT_AT, editedVersions)).toEqual({ kind: 'quantity-changed' })
    expect(
      resolveSplitAnswer(
        holding({ quantity: 60, splitDecisions: { [SPLIT_AT]: 'applied' } }),
        split,
        SPLIT_AT,
        'split-undo',
        editedVersions,
      ),
    ).toEqual({ ok: false, reason: 'quantity-changed' })
    expect(
      splitAnswer(
        holding({ quantity: 60, splitDecisions: { [SPLIT_AT]: 'applied' } }),
        split,
        SPLIT_AT,
        'split-undo',
        editedVersions,
      ),
    ).toBeNull()
  })

  it('records keep without touching the quantity', () => {
    expect(splitAnswer(holding(), split, SPLIT_AT, 'split-keep')).toEqual({
      quantity: 5,
      splitDecisions: { [SPLIT_AT]: 'kept' },
    })
  })

  it('refuses an answer to a split that is not the one the price carries, or for a delisted holding', () => {
    expect(splitAnswer(holding(), split, '2025-01-01T00:00:00.000Z', 'split-apply')).toBeNull()
    expect(splitAnswer(holding(), undefined, SPLIT_AT, 'split-apply')).toBeNull()
    expect(splitAnswer(holding(), split, SPLIT_AT, 'split-undo')).toBeNull()
    expect(
      splitAnswer(holding({ lifecycle: 'delisted' }), split, SPLIT_AT, 'split-apply'),
    ).toBeNull()
  })
})

describe('ratioLabel', () => {
  it('names forward and reverse splits the way they are announced', () => {
    expect(ratioLabel(10)).toBe('10-for-1')
    expect(ratioLabel(1.5)).toBe('1.5-for-1')
    expect(ratioLabel(0.25)).toBe('1-for-4')
  })
})
