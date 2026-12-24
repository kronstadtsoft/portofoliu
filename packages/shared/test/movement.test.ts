import { describe, expect, it } from 'vitest'
import { coverageOf, type DayTotal, dailyMovement, PRICE_GAP, previousDayClose } from '../src/index'

const holding = (holdingId: number, value: number | null, issues: string[] = []) => ({
  holdingId,
  value,
  issues,
})

type Held = readonly ReturnType<typeof holding>[]

const COMPLETE = [holding(1, 60), holding(2, 40)]

const GAP = [holding(1, 60), holding(2, null, ['missing-price'])]

const row = (
  date: string,
  totalValue: number,
  observedAt: string | null = null,
  holdings: Held | null = COMPLETE,
) => ({ date, totalValue, observedAt, coverage: coverageOf({ holdings }) })

const today = (netWorth: number, holdings: Held | null = COMPLETE) =>
  ({ netWorth, holdings }) as unknown as DayTotal

const NOON = new Date('2026-08-07T12:00:00.000Z')

describe('previousDayClose', () => {
  it('skips the row for the day in progress, however often that row is rewritten', () => {
    const points = [
      row('2026-08-07T00:00:00.000Z', 89_779.3, '2026-08-07T11:45:00.000Z'),
      row('2026-08-06T00:00:00.000Z', 143_373.73, '2026-08-06T21:40:07.000Z'),
    ]

    expect(previousDayClose(points, NOON)?.totalValue).toBe(143_373.73)
  })

  it('takes the latest earlier day when days are missing, by day and not by write time', () => {
    const points = [
      row('2026-08-07T00:00:00.000Z', 1, '2026-08-07T11:45:00.000Z'),
      row('2026-07-30T00:00:00.000Z', 2, '2026-08-06T09:00:00.000Z'),
      row('2026-08-02T00:00:00.000Z', 3, '2026-08-02T20:11:00.000Z'),
    ]

    expect(previousDayClose(points, NOON)?.totalValue).toBe(3)
  })

  it('answers the same whichever way the caller sorted the rows', () => {
    const ascending = [row('2026-08-01T00:00:00.000Z', 1), row('2026-08-05T00:00:00.000Z', 2)]

    expect(previousDayClose(ascending, NOON)?.totalValue).toBe(2)
    expect(previousDayClose([...ascending].reverse(), NOON)?.totalValue).toBe(2)
  })

  it('has nothing to offer on the first day of an account', () => {
    expect(previousDayClose([row('2026-08-07T00:00:00.000Z', 1)], NOON)).toBeNull()
  })

  it('treats a row whose date will not parse as absent rather than as day zero', () => {
    expect(previousDayClose([row('not a date', 1)], NOON)).toBeNull()
  })

  it('counts a row written late yesterday as an earlier day, not as today', () => {
    const points = [row('2026-08-06T23:59:59.999Z', 7)]

    expect(previousDayClose(points, new Date('2026-08-07T00:00:00.000Z'))?.totalValue).toBe(7)
  })
})

describe('dailyMovement', () => {
  it('dates the move by when the baseline was written, not by its date key', () => {
    const { movement, note } = dailyMovement(
      today(87_069.72),
      row('2026-08-06T00:00:00.000Z', 143_373.73, '2026-08-06T21:40:07.000Z'),
    )

    expect(note).toBeNull()
    expect(movement).toEqual({
      since: '2026-08-06T21:40:07.000Z',
      previousValue: 143_373.73,
      change: -56_304.01,
      changePct: -39.27,
    })
  })

  it('returns a note instead of a number when there is no earlier day', () => {
    const { movement, note } = dailyMovement(today(100), null)

    expect(movement).toBeNull()
    expect(note).toBe('no stored valuation from an earlier day to compare against yet')
  })

  it('refuses to invent a timestamp for a baseline that carries none', () => {
    const { movement, note } = dailyMovement(today(100), row('2026-08-06T00:00:00.000Z', 90))

    expect(movement).toBeNull()
    expect(note).toBe(
      'the stored valuation from the earlier day carries no write time, so the move cannot be honestly dated',
    )
  })

  it('reads a shrinking net debt as a rise', () => {
    const { movement } = dailyMovement(
      today(-50),
      row('2026-08-06T00:00:00.000Z', -100, '2026-08-06T21:40:07.000Z'),
    )

    expect(movement).toMatchObject({ change: 50, changePct: 50 })
  })

  it('reports the change but no percentage against a baseline of zero', () => {
    const { movement } = dailyMovement(
      today(100),
      row('2026-08-06T00:00:00.000Z', 0, '2026-08-06T21:40:07.000Z'),
    )

    expect(movement?.change).toBe(100)
    expect(movement?.changePct).toBeNull()
  })

  it('compares nothing when either day left out a holding for want of a price', () => {
    const whole = row('2026-08-06T00:00:00.000Z', 100, '2026-08-06T21:40:07.000Z')
    const partial = row('2026-08-06T00:00:00.000Z', 60, '2026-08-06T21:40:07.000Z', GAP)

    expect(dailyMovement(today(60, GAP), whole)).toEqual({
      movement: null,
      note: PRICE_GAP,
      reason: 'price-gap',
    })
    expect(dailyMovement(today(100), partial)).toEqual({
      movement: null,
      note: PRICE_GAP,
      reason: 'price-gap',
    })
  })

  it('still measures a day on which a holding was closed or added without a value', () => {
    const before = row('2026-08-06T00:00:00.000Z', 100, '2026-08-06T21:40:07.000Z')

    for (const holdings of [
      [holding(1, 90)],
      [holding(1, 90), holding(3, null, ['missing-manual-value'])],
      [holding(1, 90), holding(3, null, ['missing-price'])],
    ]) {
      expect(dailyMovement(today(90, holdings), before).movement?.changePct).toBe(-10)
    }
  })
})
