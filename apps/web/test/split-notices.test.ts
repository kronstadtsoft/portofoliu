import { describe, expect, it } from 'vitest'
import type { HoldingDoc, HoldingVersionRow } from '../app/lib/cms-docs.server'
import {
  inspectAppliedSplit,
  ratioLabel,
  resolveSplitAnswer,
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
  splitRatios: {},
  sectors: null,
  countries: null,
  dividendSkipped: null,
  ...overrides,
})

const splits = new Map([['NVDA', { at: SPLIT_AT, ratio: 10 }]])

const verifiedVersions: readonly HoldingVersionRow[] = [
  { quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } },
  { quantity: 5, splitDecisions: {} },
]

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
        quantity: 5,
        adjusted: 50,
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

  it('keeps an undoable line once the quantity was adjusted and history verifies the transition', () => {
    const versions = new Map<number, readonly HoldingVersionRow[] | null>([[7, verifiedVersions]])
    const [notice] = splitNotices(
      [holding({ quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } })],
      splits,
      'UTC',
      versions,
    )
    expect(notice).toMatchObject({ applied: true, undoable: true, quantity: 5, adjusted: 50 })
  })

  it('marks an applied split as not undoable when version history is missing, empty, or evicted', () => {
    const applied = holding({ quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } })
    const [withoutHistory] = splitNotices([applied], splits, 'UTC')
    expect(withoutHistory).toMatchObject({ applied: true, undoable: false })

    const [failedRead] = splitNotices([applied], splits, 'UTC', new Map([[7, null]]))
    expect(failedRead).toMatchObject({ applied: true, undoable: false })

    const [emptyHistory] = splitNotices([applied], splits, 'UTC', new Map([[7, []]]))
    expect(emptyHistory).toMatchObject({ applied: true, undoable: false })

    const evicted = Array.from({ length: 20 }, () => ({
      quantity: 50,
      splitDecisions: { [SPLIT_AT]: 'applied' as const },
    }))
    const [evictedNotice] = splitNotices([applied], splits, 'UTC', new Map([[7, evicted]]))
    expect(evictedNotice).toMatchObject({ applied: true, undoable: false })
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

describe('inspectAppliedSplit', () => {
  it('fails closed when versions are null, undefined, empty, or lack a pre-application transition', () => {
    expect(inspectAppliedSplit(50, SPLIT_AT, null)).toEqual({
      status: 'blocked',
      reason: 'history-unavailable',
    })
    expect(inspectAppliedSplit(50, SPLIT_AT, undefined)).toEqual({
      status: 'blocked',
      reason: 'history-unavailable',
    })
    expect(inspectAppliedSplit(50, SPLIT_AT, [])).toEqual({
      status: 'blocked',
      reason: 'history-unavailable',
    })

    // 20 retained versions all carrying `'applied'` — the pre-application snapshot was evicted.
    const evictedVersions: readonly HoldingVersionRow[] = Array.from({ length: 20 }, () => ({
      quantity: 50,
      splitDecisions: { [SPLIT_AT]: 'applied' },
    }))
    expect(inspectAppliedSplit(50, SPLIT_AT, evictedVersions)).toEqual({
      status: 'blocked',
      reason: 'history-unavailable',
    })

    // Latest version does not record the split as applied.
    expect(
      inspectAppliedSplit(50, SPLIT_AT, [
        { quantity: 50, splitDecisions: {} },
        { quantity: 5, splitDecisions: {} },
      ]),
    ).toEqual({ status: 'blocked', reason: 'history-unavailable' })

    // Pre-application version has a non-positive quantity.
    expect(
      inspectAppliedSplit(50, SPLIT_AT, [
        { quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } },
        { quantity: 0, splitDecisions: {} },
      ]),
    ).toEqual({ status: 'blocked', reason: 'history-unavailable' })
  })

  it('allows undo when non-quantity edits followed the split and blocks any intermediate quantity edit', () => {
    const notesEdited: readonly HoldingVersionRow[] = [
      { quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } },
      { quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } },
      { quantity: 5, splitDecisions: {} },
    ]
    expect(inspectAppliedSplit(50, SPLIT_AT, notesEdited)).toEqual({
      status: 'safe',
      restoreQuantity: 5,
    })

    const roundTrippedEdit: readonly HoldingVersionRow[] = [
      { quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } },
      { quantity: 60, splitDecisions: { [SPLIT_AT]: 'applied' } },
      { quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } },
      { quantity: 5, splitDecisions: {} },
    ]
    expect(inspectAppliedSplit(50, SPLIT_AT, roundTrippedEdit)).toEqual({
      status: 'blocked',
      reason: 'quantity-changed',
    })
  })
})

describe('resolveSplitAnswer', () => {
  const split = { at: SPLIT_AT, ratio: 10 }

  it('multiplies the quantity once and records it, and undo restores exact pre-split quantity from history', () => {
    const applied = resolveSplitAnswer(holding(), split, SPLIT_AT, 'split-apply')
    expect(applied).toEqual({
      ok: true,
      quantity: 50,
      splitDecisions: { [SPLIT_AT]: 'applied' },
      splitRatios: { [SPLIT_AT]: 10 },
    })

    const adjusted = holding({ quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } })
    expect(resolveSplitAnswer(adjusted, split, SPLIT_AT, 'split-apply')).toEqual({
      ok: false,
      reason: 'stale',
    })
    expect(resolveSplitAnswer(adjusted, split, SPLIT_AT, 'split-undo', verifiedVersions)).toEqual({
      ok: true,
      quantity: 5,
      splitDecisions: {},
      splitRatios: {},
    })
  })

  it('rounds apply cleanly to avoid IEEE-754 drift and restores exact pre-split quantity on undo', () => {
    const fractional = { at: SPLIT_AT, ratio: 0.3 }
    const applied = resolveSplitAnswer(
      holding({ quantity: 7 }),
      fractional,
      SPLIT_AT,
      'split-apply',
    )
    expect(applied).toEqual({
      ok: true,
      quantity: 2.1,
      splitDecisions: { [SPLIT_AT]: 'applied' },
      splitRatios: { [SPLIT_AT]: 0.3 },
    })

    const versions: readonly HoldingVersionRow[] = [
      { quantity: 2.1, splitDecisions: { [SPLIT_AT]: 'applied' } },
      { quantity: 7, splitDecisions: {} },
    ]
    const undone = resolveSplitAnswer(
      holding({ quantity: 2.1, splitDecisions: { [SPLIT_AT]: 'applied' } }),
      fractional,
      SPLIT_AT,
      'split-undo',
      versions,
    )
    expect(undone).toEqual({ ok: true, quantity: 7, splitDecisions: {}, splitRatios: {} })
  })

  it('refuses reverse split apply when a positive quantity would round down to 0', () => {
    const reverse = { at: SPLIT_AT, ratio: 0.1 }
    expect(
      resolveSplitAnswer(holding({ quantity: 0.000_000_01 }), reverse, SPLIT_AT, 'split-apply'),
    ).toEqual({ ok: false, reason: 'rounds-to-zero' })
  })

  it('fails closed on undo when history is null, empty, or evicted past 20 versions', () => {
    const adjusted = holding({ quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } })
    expect(resolveSplitAnswer(adjusted, split, SPLIT_AT, 'split-undo', null)).toEqual({
      ok: false,
      reason: 'history-unavailable',
    })
    expect(resolveSplitAnswer(adjusted, split, SPLIT_AT, 'split-undo', [])).toEqual({
      ok: false,
      reason: 'history-unavailable',
    })
    const evicted: readonly HoldingVersionRow[] = Array.from({ length: 20 }, () => ({
      quantity: 50,
      splitDecisions: { [SPLIT_AT]: 'applied' },
    }))
    expect(resolveSplitAnswer(adjusted, split, SPLIT_AT, 'split-undo', evicted)).toEqual({
      ok: false,
      reason: 'history-unavailable',
    })
  })

  it('refuses undo when quantity was edited after the split was applied', () => {
    const editedVersions: readonly HoldingVersionRow[] = [
      { quantity: 60, splitDecisions: { [SPLIT_AT]: 'applied' } },
      { quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } },
      { quantity: 5, splitDecisions: {} },
    ]
    expect(inspectAppliedSplit(60, SPLIT_AT, editedVersions)).toEqual({
      status: 'blocked',
      reason: 'quantity-changed',
    })
    expect(
      resolveSplitAnswer(
        holding({ quantity: 60, splitDecisions: { [SPLIT_AT]: 'applied' } }),
        split,
        SPLIT_AT,
        'split-undo',
        editedVersions,
      ),
    ).toEqual({ ok: false, reason: 'quantity-changed' })
  })

  it('records keep without touching the quantity', () => {
    expect(resolveSplitAnswer(holding(), split, SPLIT_AT, 'split-keep')).toEqual({
      ok: true,
      quantity: 5,
      splitDecisions: { [SPLIT_AT]: 'kept' },
      splitRatios: { [SPLIT_AT]: 10 },
    })
  })

  it('refuses an answer to a split that is not the one the price carries, or for a delisted holding', () => {
    expect(resolveSplitAnswer(holding(), split, '2025-01-01T00:00:00.000Z', 'split-apply')).toEqual(
      { ok: false, reason: 'stale' },
    )
    expect(resolveSplitAnswer(holding(), undefined, SPLIT_AT, 'split-apply')).toEqual({
      ok: false,
      reason: 'stale',
    })
    expect(resolveSplitAnswer(holding(), split, SPLIT_AT, 'split-undo', verifiedVersions)).toEqual({
      ok: false,
      reason: 'stale',
    })
    expect(
      resolveSplitAnswer(holding({ lifecycle: 'delisted' }), split, SPLIT_AT, 'split-apply'),
    ).toEqual({ ok: false, reason: 'stale' })
  })
})

describe('ratioLabel', () => {
  it('names forward and reverse splits the way they are announced', () => {
    expect(ratioLabel(10)).toBe('10-for-1')
    expect(ratioLabel(1.5)).toBe('1.5-for-1')
    expect(ratioLabel(0.25)).toBe('1-for-4')
  })
})
