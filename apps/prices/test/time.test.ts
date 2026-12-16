import { ageInHours, ageInMinutes, oldestOf, wallClockToUtc } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { startOfUtcDayIso } from '../src/time'

describe('startOfUtcDayIso', () => {
  it('truncates an afternoon run to midnight UTC, matching the snapshot index', () => {
    expect(startOfUtcDayIso(new Date('2026-08-01T14:32:11.482Z'))).toBe('2026-08-01T00:00:00.000Z')
  })

  it('is already midnight for a run that lands exactly on the boundary', () => {
    expect(startOfUtcDayIso(new Date('2026-08-01T00:00:00.000Z'))).toBe('2026-08-01T00:00:00.000Z')
  })

  it('keeps a late-evening run on its own UTC day', () => {
    expect(startOfUtcDayIso(new Date('2026-07-31T23:59:59.999Z'))).toBe('2026-07-31T00:00:00.000Z')
  })

  it('gives two runs on the same UTC day the same snapshot key', () => {
    const morning = startOfUtcDayIso(new Date('2026-08-01T06:15:00.000Z'))
    const evening = startOfUtcDayIso(new Date('2026-08-01T21:45:00.000Z'))

    expect(morning).toBe(evening)
  })
})

describe('wallClockToUtc', () => {
  it('reads a Bucharest summer timestamp as UTC+3', () => {
    expect(wallClockToUtc(Date.UTC(2026, 6, 31, 17, 53, 0), 'Europe/Bucharest').toISOString()).toBe(
      '2026-07-31T14:53:00.000Z',
    )
  })

  it('reads a Bucharest winter timestamp as UTC+2', () => {
    expect(wallClockToUtc(Date.UTC(2026, 0, 15, 17, 53, 0), 'Europe/Bucharest').toISOString()).toBe(
      '2026-01-15T15:53:00.000Z',
    )
  })
})

describe('ages', () => {
  it('measures minutes since a timestamp', () => {
    expect(ageInMinutes('2026-08-01T00:00:00.000Z', new Date('2026-08-01T02:30:00.000Z'))).toBe(150)
  })

  it('measures hours since a timestamp', () => {
    expect(ageInHours('2026-07-30T00:00:00.000Z', new Date('2026-08-01T00:00:00.000Z'))).toBe(48)
  })

  it('reports an unreadable timestamp rather than guessing', () => {
    expect(ageInMinutes('not a date', new Date())).toBeUndefined()
  })
})

describe('oldestOf', () => {
  it('compares instants rather than strings, so a stamp without milliseconds sorts right', () => {
    expect(oldestOf(['2026-08-04T09:00:00.500Z', null, '2026-08-04T09:00:00Z'])).toBe(
      '2026-08-04T09:00:00Z',
    )
  })

  it('is null when it is given no instant', () => {
    expect(oldestOf([null, null])).toBeNull()
  })
})
