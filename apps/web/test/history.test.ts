import { describe, expect, it } from 'vitest'
import { historyOf, historyRangeOf, rangeStart } from '../app/lib/history'

const NOW = new Date('2026-12-16T09:00:00.000Z')

const day = (date: string, totalValue: number, baseCurrency = 'EUR') => ({
  date: `${date}T00:00:00.000Z`,
  totalValue,
  baseCurrency,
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

  it('claims no change with fewer than two totals, or from a zero', () => {
    expect(historyOf([day('2026-12-01', 100)], 'EUR', null).changePct).toBeNull()
    expect(
      historyOf([day('2026-12-01', 0), day('2026-12-02', 5)], 'EUR', null).changePct,
    ).toBeNull()
  })

  it('keeps only the totals inside the range', () => {
    const history = historyOf(
      [day('2026-11-01', 90), day('2026-12-01', 100), day('2026-12-02', 102)],
      'EUR',
      '2026-11-17T00:00:00.000Z',
    )

    expect(history.points).toHaveLength(2)
  })
})
