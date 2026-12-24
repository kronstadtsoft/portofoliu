import { describe, expect, it } from 'vitest'
import { historyOf, historyRangeOf, rangeStart, readFrom } from '../app/lib/history'

const NOW = new Date('2026-12-16T09:00:00.000Z')

const COMPLETE = { valued: new Set([1, 2]), unpriced: new Set<number>() }

const GAP = { valued: new Set([1]), unpriced: new Set([2]) }

const day = (date: string, totalValue: number, baseCurrency = 'EUR', coverage = COMPLETE) => ({
  date: `${date}T00:00:00.000Z`,
  totalValue,
  baseCurrency,
  coverage,
})

describe('history ranges', () => {
  it('reads an unknown range as the default thirty days', () => {
    expect(historyRangeOf(null)).toBe('30d')
    expect(historyRangeOf('5y')).toBe('30d')
    expect(historyRangeOf('ytd')).toBe('ytd')
  })

  it('starts each range on a whole UTC day', () => {
    expect(rangeStart('30d', NOW)).toBe('2026-11-17T00:00:00.000Z')
    expect(rangeStart('ytd', NOW)).toBe('2026-01-01T00:00:00.000Z')
    expect(rangeStart('1y', NOW)).toBe('2025-12-17T00:00:00.000Z')
    expect(rangeStart('all', NOW)).toBeNull()
    expect(readFrom('30d', NOW)).toBe('2026-11-09T00:00:00.000Z')
  })
})

describe('the trend states what it leaves out', () => {
  it('counts the days without a stored total', () => {
    const history = historyOf(
      [day('2026-12-01', 100), day('2026-12-02', 110), day('2026-12-10', 121)],
      'EUR',
      null,
    )

    expect(history.days).toBe(10)
    expect(history.missing).toBe(7)
    expect(history.changePct).toBeCloseTo(21, 6)
  })

  it('leaves out totals in another base currency instead of reporting the switch as a gain', () => {
    const history = historyOf(
      [day('2026-12-01', 500, 'RON'), day('2026-12-02', 100), day('2026-12-03', 101)],
      'EUR',
      null,
    )

    expect(history.excluded).toBe(1)
    expect(history.points.map((point) => point.value)).toEqual([100, 101])
    expect(history.changePct).toBeCloseTo(1, 6)
  })

  it('claims no change with fewer than two totals', () => {
    expect(historyOf([day('2026-12-01', 100)], 'EUR', null).changePct).toBeNull()
  })

  it('starts the line at the first recorded day, after the zero nights of a new ledger', () => {
    const real = Array.from({ length: 40 }, (_, index) =>
      day(new Date(Date.UTC(2026, 10, 3 + index)).toISOString().slice(0, 10), 1000 + index),
    )
    const history = historyOf([day('2026-11-01', 0), day('2026-11-02', 0), ...real], 'EUR', null)

    expect(history.trimmed).toBe(2)
    expect(history.points).toHaveLength(40)
    expect(history.points[0]?.date).toBe('2026-11-03T00:00:00.000Z')
    expect(history.days).toBe(40)
    expect(history.missing).toBe(0)
    expect(history.changePct).toBeCloseTo(3.9, 6)
  })

  it('draws nothing for a ledger that has only ever stored zero', () => {
    const history = historyOf([day('2026-12-01', 0), day('2026-12-02', 0)], 'EUR', null)

    expect(history.points).toHaveLength(0)
    expect(history.trimmed).toBe(2)
    expect(history.days).toBe(0)
    expect(history.changePct).toBeNull()
  })

  it('keeps a zero in the middle as a point on the line', () => {
    const history = historyOf(
      [day('2026-12-01', 100), day('2026-12-02', 0), day('2026-12-03', 120)],
      'EUR',
      null,
    )

    expect(history.points.map((point) => point.value)).toEqual([100, 0, 120])
    expect(history.changePct).toBeCloseTo(20, 6)
  })

  it('draws the line from a zero but reports no percentage from it', () => {
    const history = historyOf(
      [day('2026-12-01', 5, 'RON'), day('2026-12-02', 0), day('2026-12-03', 5)],
      'EUR',
      null,
    )

    expect(history.points).toHaveLength(2)
    expect(history.changePct).toBeNull()
  })

  it('counts each day once: drawn, missing, or in another currency', () => {
    const history = historyOf(
      [
        day('2026-12-01', 500, 'RON'),
        day('2026-12-02', 510, 'RON'),
        day('2026-12-04', 100),
        day('2026-12-06', 104),
      ],
      'EUR',
      null,
    )

    expect(history.days).toBe(6)
    expect(history.points).toHaveLength(2)
    expect(history.excluded).toBe(2)
    expect(history.missing).toBe(2)
    expect(history.points.length + history.excluded + history.missing).toBe(history.days)
  })

  it('keeps only the totals inside the range', () => {
    const history = historyOf(
      [day('2026-11-01', 90), day('2026-12-01', 100), day('2026-12-02', 102)],
      'EUR',
      '2026-11-17T00:00:00.000Z',
    )

    expect(history.points).toHaveLength(2)
  })

  it('leaves out a day that lost a price at the start of the range, seen from the day before', () => {
    const history = historyOf(
      [
        day('2026-11-30', 99),
        day('2026-12-01', 60, 'EUR', GAP),
        day('2026-12-02', 100),
        day('2026-12-03', 101),
      ],
      'EUR',
      '2026-12-01T00:00:00.000Z',
    )

    expect(history.points.map((point) => point.value)).toEqual([100, 101])
    expect(history.changePct).toBeCloseTo(1, 6)
    expect(history.incomplete).toBe(1)
  })

  it('keeps the days before a new holding got its first price', () => {
    const history = historyOf(
      [
        day('2026-12-01', 60, 'EUR', GAP),
        day('2026-12-02', 60, 'EUR', GAP),
        day('2026-12-03', 100),
      ],
      'EUR',
      null,
    )

    expect(history.points).toHaveLength(3)
  })

  it('still draws a line when two holdings take turns to lose their price', () => {
    const otherGap = { valued: new Set([2]), unpriced: new Set([1]) }
    const history = historyOf(
      ['01', '02', '03', '04'].map((date, index) =>
        day(`2026-12-${date}`, 60, 'EUR', index % 2 === 0 ? GAP : otherGap),
      ),
      'EUR',
      null,
    )

    expect(history.points).toHaveLength(2)
  })

  it('leaves out a day that lost a price, inside the line and at its end', () => {
    const history = historyOf(
      [
        day('2026-12-01', 100),
        day('2026-12-02', 60, 'EUR', GAP),
        day('2026-12-03', 102),
        day('2026-12-04', 61, 'EUR', GAP),
      ],
      'EUR',
      null,
    )

    expect(history.points.map((point) => point.value)).toEqual([100, 102])
    expect(history.incomplete).toBe(2)
    expect(history.missing).toBe(0)
  })

  it('takes a lasting lack of a price as how the ledger stands', () => {
    const lasting = Array.from({ length: 12 }, (_, index) =>
      day(`2026-12-${String(index + 2).padStart(2, '0')}`, 60, 'EUR', GAP),
    )
    const history = historyOf([day('2026-12-01', 100), ...lasting], 'EUR', null)

    expect(history.incomplete).toBe(7)
    expect(history.points.at(-1)?.value).toBe(60)
  })
})
