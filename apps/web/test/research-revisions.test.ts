import { describe, expect, it } from 'vitest'
import {
  anchoringStreak,
  dailyPrices,
  type PricePoint,
  priceSeriesFor,
  type ResearchVersionRow,
  type RevisionPoint,
  revisionHistory,
  seriesWindowStart,
  utcDay,
} from '../app/lib/research-revisions'

const revisionSeries = (rows: readonly ResearchVersionRow[]) => revisionHistory(rows).revisions

const version = (savedAt: string, doc: Record<string, unknown>): ResearchVersionRow => ({
  savedAt,
  doc,
})

const point = (valuePerShare: number | null): Record<string, unknown> => ({
  intrinsicValue: { valuePerShare },
})

const scenarios = (...rows: readonly (readonly [number, number])[]): Record<string, unknown> => ({
  intrinsicValue: { valuePerShare: null },
  scenarios: rows.map(([valuePerShare, probabilityPct], index) => ({
    id: `s${index}`,
    name: `Scenario ${index}`,
    valuePerShare,
    probabilityPct,
  })),
})

describe('revisionSeries', () => {
  it('keeps one point per change and collapses versions that repeat a value', () => {
    const series = revisionSeries([
      version('2026-01-01T00:00:00.000Z', point(100)),
      version('2026-01-02T00:00:00.000Z', point(100)),
      version('2026-01-03T00:00:00.000Z', point(120)),
      version('2026-01-04T00:00:00.000Z', point(120)),
      version('2026-01-05T00:00:00.000Z', point(90)),
    ])
    expect(series.map((row) => [row.date.slice(0, 10), row.value])).toEqual([
      ['2026-01-01', 100],
      ['2026-01-03', 120],
      ['2026-01-05', 90],
    ])
  })

  it('starts again when the valuation changes currency', () => {
    const valued = (valuePerShare: number, currency: string) => ({
      intrinsicValue: { valuePerShare, currency },
    })
    const series = revisionSeries([
      version('2026-01-01T00:00:00.000Z', valued(100, 'USD')),
      version('2026-01-02T00:00:00.000Z', valued(110, 'USD')),
      version('2026-01-03T00:00:00.000Z', valued(500, 'RON')),
      version('2026-01-04T00:00:00.000Z', valued(520, 'RON')),
    ])
    expect(series.map(({ value }) => value)).toEqual([500, 520])
    const cleared = { intrinsicValue: { valuePerShare: null, currency: 'RON' } }
    expect(
      revisionSeries([
        version('2026-01-01T00:00:00.000Z', valued(100, 'USD')),
        version('2026-01-02T00:00:00.000Z', cleared),
      ]),
    ).toEqual([])
  })

  it('falls back to the scenario expected value and marks the basis', () => {
    const series = revisionSeries([
      version('2026-01-01T00:00:00.000Z', point(100)),
      version('2026-01-02T00:00:00.000Z', scenarios([80, 25], [150, 50], [220, 25])),
    ])
    expect(series[0]?.basis).toBe('point')
    expect(series[1]?.basis).toBe('ev')
    expect(series[1]?.value).toBeCloseTo(150, 6)
  })

  it('skips a version that carries neither a point estimate nor a valued scenario', () => {
    const series = revisionSeries([
      version('2026-01-01T00:00:00.000Z', point(null)),
      version('2026-01-02T00:00:00.000Z', { intrinsicValue: {}, scenarios: [] }),
      version('2026-01-03T00:00:00.000Z', point(50)),
    ])
    expect(series).toHaveLength(1)
    expect(series[0]?.value).toBe(50)
  })

  it('carries the reason written on the revision itself', () => {
    const series = revisionSeries([
      version('2026-01-01T00:00:00.000Z', { ...point(100), revisionReason: 'First cut' }),
      version('2026-01-02T00:00:00.000Z', { ...point(120), revisionReason: 'Margins held' }),
      version('2026-01-03T00:00:00.000Z', point(140)),
    ])
    expect(series.map((row) => row.reason)).toEqual(['First cut', 'Margins held', null])
  })

  it('never lets a collapsed version lend its reason to the revision that follows', () => {
    const series = revisionSeries([
      version('2026-01-01T00:00:00.000Z', { ...point(100), revisionReason: 'Opened' }),
      version('2026-01-02T00:00:00.000Z', { ...point(100), revisionReason: 'Fixed a typo' }),
      version('2026-01-03T00:00:00.000Z', point(130)),
    ])
    expect(series).toHaveLength(2)
    expect(series[1]?.reason).toBeNull()
  })

  it('ignores a version with no savedAt stamp', () => {
    expect(revisionSeries([{ savedAt: null, doc: point(100) }])).toEqual([])
  })
})

const priced = (fetchedAt: string, price: number, currency = 'EUR') => ({
  fetchedAt,
  price,
  currency,
})

describe('dailyPrices', () => {
  it('keeps the last row of each UTC day, in ascending order', () => {
    expect(
      dailyPrices([
        priced('2026-01-02T09:00:00.000Z', 11),
        priced('2026-01-01T09:00:00.000Z', 9),
        priced('2026-01-01T21:30:00.000Z', 10),
        priced('2026-01-02T23:59:59.000Z', 12),
      ]),
    ).toEqual([
      { date: '2026-01-01', price: 10 },
      { date: '2026-01-02', price: 12 },
    ])
  })

  it('drops a row whose stamp is not a date', () => {
    expect(dailyPrices([priced('whenever', 4)])).toEqual([])
  })
})

describe('priceSeriesFor', () => {
  const rows = [priced('2026-01-01T21:30:00.000Z', 10), priced('2026-01-02T21:30:00.000Z', 12)]

  it('downsamples a series that shares the note currency', () => {
    expect(priceSeriesFor(rows, 'EUR')).toEqual([
      { date: '2026-01-01', price: 10 },
      { date: '2026-01-02', price: 12 },
    ])
  })

  it('drops a series quoted in another currency than the valuation', () => {
    expect(priceSeriesFor(rows, 'USD')).toEqual([])
  })

  it('drops a series whose currency changed mid-history', () => {
    expect(
      priceSeriesFor([...rows, priced('2026-01-03T21:30:00.000Z', 1200, 'GBp')], 'EUR'),
    ).toEqual([])
  })

  it('drops the series where the note carries no currency at all', () => {
    expect(priceSeriesFor(rows, '')).toEqual([])
  })
})

describe('seriesWindowStart', () => {
  const now = new Date('2026-06-01T00:00:00.000Z')

  it('leads the anchoring lookback with a grace margin, so the 30-day anchor price exists', () => {
    expect(seriesWindowStart('2026-05-31T00:00:00.000Z', now)).toBe('2026-04-21T00:00:00.000Z')
    const windowStart = utcDay(seriesWindowStart('2026-05-31T00:00:00.000Z', now)) ?? ''
    const anchorDay = '2026-05-01'
    expect(windowStart < anchorDay).toBe(true)
  })

  it('never reaches back further than a year', () => {
    expect(utcDay(seriesWindowStart('2020-01-01T00:00:00.000Z', now))).toBe('2025-06-01')
    expect(utcDay(seriesWindowStart(null, now))).toBe('2025-06-01')
  })
})

const rising: readonly PricePoint[] = Array.from({ length: 200 }, (_unused, index) => ({
  date: new Date(Date.UTC(2026, 0, 1) + index * 86_400_000).toISOString().slice(0, 10),
  price: 100 + index,
}))

const revision = (
  day: number,
  value: number,
  basis: RevisionPoint['basis'] = 'point',
): RevisionPoint => ({
  date: new Date(Date.UTC(2026, 0, 1) + day * 86_400_000).toISOString(),
  value,
  basis,
  reason: null,
})

describe('anchoringStreak', () => {
  it('fires once the streak reaches the threshold', () => {
    const points = [revision(40, 100), revision(70, 110), revision(100, 120), revision(130, 130)]
    expect(anchoringStreak(points, rising, 3)).toEqual({ streak: 3, flagged: true })
  })

  it('respects a higher threshold', () => {
    const points = [revision(40, 100), revision(70, 110), revision(100, 120), revision(130, 130)]
    expect(anchoringStreak(points, rising, 4).flagged).toBe(false)
  })

  it('breaks the streak on a revision that moved against the price', () => {
    const points = [revision(40, 100), revision(70, 110), revision(100, 120), revision(130, 115)]
    expect(anchoringStreak(points, rising, 3)).toEqual({ streak: 0, flagged: false })
  })

  it('breaks the streak where the price series has nothing to compare', () => {
    const points = [revision(40, 100), revision(70, 110), revision(100, 120), revision(130, 130)]
    const late = rising.filter((row) => row.date >= '2026-04-01')
    expect(anchoringStreak(points, late, 3).flagged).toBe(false)
  })

  it('breaks the streak where the price did not move at all', () => {
    const flat = rising.map((row) => ({ ...row, price: 100 }))
    const points = [revision(40, 100), revision(70, 110), revision(100, 120), revision(130, 130)]
    expect(anchoringStreak(points, flat, 3)).toEqual({ streak: 0, flagged: false })
  })

  it('breaks the streak where the valuation was restated to the same number', () => {
    const points = [revision(40, 100), revision(70, 110), revision(100, 120), revision(130, 120)]
    expect(anchoringStreak(points, rising, 2)).toEqual({ streak: 0, flagged: false })
  })

  it('breaks the streak where the basis changed rather than the valuation', () => {
    const points = [
      revision(40, 100),
      revision(70, 110),
      revision(100, 120),
      revision(130, 130, 'ev'),
    ]
    expect(anchoringStreak(points, rising, 2)).toEqual({ streak: 0, flagged: false })
  })

  it('has no verdict to give on a single revision', () => {
    expect(anchoringStreak([revision(40, 100)], rising, 3)).toEqual({ streak: 0, flagged: false })
    expect(anchoringStreak([], rising, 3)).toEqual({ streak: 0, flagged: false })
  })
})

describe('a change of currency in the history', () => {
  const told = (...values: readonly (readonly [number | null, string])[]) =>
    revisionHistory(
      values.map(([valuePerShare, currency], day) =>
        version(`2026-01-0${day + 1}T00:00:00.000Z`, {
          intrinsicValue: { valuePerShare, currency },
        }),
      ),
    ).otherCurrency

  it('is told once it left a value out', () => {
    expect(told([100, 'USD'], [100, 'RON'])).toBe(true)
    expect(told([100, 'USD'], [null, 'RON'])).toBe(true)
  })

  it('is not told when every value is there', () => {
    expect(told([100, 'RON'], [120, 'RON'])).toBe(false)
    expect(told([null, 'USD'], [100, 'RON'])).toBe(false)
  })
})
