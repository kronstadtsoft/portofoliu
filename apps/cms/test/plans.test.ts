import { isApiPlan, secondsUntilNextUtcDay, usageDayOf } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'

const SECONDS_PER_DAY = 86_400

const at = (iso: string): Date => new Date(iso)

describe('the plans a personal key is metered against', () => {
  it('recognises only the two plan names, whatever a stored row says', () => {
    expect(isApiPlan('free')).toBe(true)
    expect(isApiPlan('plus')).toBe(true)
    expect(isApiPlan('pro')).toBe(false)
    expect(isApiPlan('')).toBe(false)
    expect(isApiPlan(null)).toBe(false)
    expect(isApiPlan(undefined)).toBe(false)
    expect(isApiPlan(0)).toBe(false)
  })
})

describe('the day a usage row is filed under', () => {
  it('is the UTC calendar day, written as YYYY-MM-DD', () => {
    expect(usageDayOf(at('2026-08-06T12:34:56.789Z'))).toBe('2026-08-06')
    expect(usageDayOf(at('2026-01-01T00:00:00.000Z'))).toBe('2026-01-01')
  })

  it('turns over at midnight UTC and not at any local midnight', () => {
    expect(usageDayOf(at('2026-08-06T23:59:59.999Z'))).toBe('2026-08-06')
    expect(usageDayOf(at('2026-08-07T00:00:00.000Z'))).toBe('2026-08-07')
    expect(usageDayOf(at('2026-08-06T22:00:00.000Z'))).toBe('2026-08-06')
  })

  it('reads the same day whichever offset the same instant is written in', () => {
    expect(usageDayOf(at('2026-08-06T23:30:00+02:00'))).toBe(usageDayOf(at('2026-08-06T21:30:00Z')))
  })
})

describe('the seconds a refused caller is told to wait for the daily count to reset', () => {
  it('is never zero, so a client that sleeps on it always makes progress', () => {
    expect(secondsUntilNextUtcDay(at('2026-08-06T23:59:59.999Z'))).toBe(1)
    expect(secondsUntilNextUtcDay(at('2026-08-06T23:59:59.001Z'))).toBe(1)
  })

  it('is never longer than the day it is counting down', () => {
    expect(secondsUntilNextUtcDay(at('2026-08-06T00:00:00.000Z'))).toBe(SECONDS_PER_DAY)
    for (const hour of [0, 1, 6, 12, 18, 23]) {
      const reset = secondsUntilNextUtcDay(at(`2026-08-06T${String(hour).padStart(2, '0')}:07:11Z`))
      expect(reset, `hour ${hour}`).toBeGreaterThanOrEqual(1)
      expect(reset, `hour ${hour}`).toBeLessThanOrEqual(SECONDS_PER_DAY)
    }
  })

  it('counts to the next midnight across a month and a year boundary alike', () => {
    expect(secondsUntilNextUtcDay(at('2026-08-31T23:00:00.000Z'))).toBe(3600)
    expect(secondsUntilNextUtcDay(at('2026-12-31T23:00:00.000Z'))).toBe(3600)
    expect(usageDayOf(at('2026-12-31T23:59:59.999Z'))).toBe('2026-12-31')
  })
})
