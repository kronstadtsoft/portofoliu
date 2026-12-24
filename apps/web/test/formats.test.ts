import { describe, expect, it } from 'vitest'
import {
  formatDay,
  formatDayOf,
  formatShortDay,
  formatSince,
  formatStamp,
  startOfDayIn,
} from '../app/lib/formats'

describe('formatShortDay', () => {
  it('names the day of a trade in the member’s zone, without its time', () => {
    expect(formatShortDay('2026-10-16T21:30:00.000Z', 'UTC')).toMatch(/^Fri,? 16 Oct$/)
    expect(formatShortDay('2026-10-16T21:30:00.000Z', 'Europe/Bucharest')).toMatch(/^Sat,? 17 Oct$/)
  })

  it('has nothing to say about an unreadable time', () => {
    expect(formatShortDay('not a date', 'UTC')).toBeNull()
  })
})

describe('formatStamp', () => {
  it('shows the wall-clock time of the member’s zone and names no zone', () => {
    expect(formatStamp('2026-10-16T23:30:00.000Z', 'Europe/Bucharest')).toMatch(
      /^Sat,? 17 Oct, 02:30$/,
    )
    expect(formatStamp('2026-10-16T23:30:00.000Z', 'America/New_York')).toMatch(
      /^Fri,? 16 Oct, 19:30$/,
    )
  })
})

describe('formatSince', () => {
  it('gives the full stamp and the short day of the same instant in the same zone', () => {
    expect(formatSince('2026-10-16T23:30:00.000Z', 'Europe/Bucharest')).toEqual({
      at: '2026-10-16T23:30:00.000Z',
      stamp: expect.stringMatching(/^Sat,? 17 Oct, 02:30$/),
      day: expect.stringMatching(/^Sat,? 17 Oct$/),
    })
  })

  it('has nothing to say about an unreadable time', () => {
    expect(formatSince('not a date', 'UTC')).toBeNull()
  })
})

describe('calendar days', () => {
  it('reads a stored calendar day on that day, whatever the member’s zone', () => {
    expect(formatDay('2026-10-16T00:00:00.000Z')).toBe('16 Oct 2026')
  })

  it('reads an instant on the member’s own day', () => {
    expect(formatDayOf('2026-10-16T22:30:00.000Z', 'Europe/Bucharest')).toBe('17 Oct 2026')
    expect(formatDayOf('2026-10-16T22:30:00.000Z', 'America/Los_Angeles')).toBe('16 Oct 2026')
  })

  it('keys today by the member’s day, at midnight UTC like every stored day', () => {
    const lateEvening = new Date('2026-12-18T22:30:00.000Z')
    expect(startOfDayIn(lateEvening, 'Europe/Bucharest')).toBe('2026-12-19T00:00:00.000Z')
    expect(startOfDayIn(lateEvening, 'UTC')).toBe('2026-12-18T00:00:00.000Z')
    expect(startOfDayIn(lateEvening, 'Pacific/Honolulu')).toBe('2026-12-18T00:00:00.000Z')
  })
})
