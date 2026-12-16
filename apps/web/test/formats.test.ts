import { describe, expect, it } from 'vitest'
import { formatShortDay, formatSince } from '../app/lib/formats'

describe('formatShortDay', () => {
  it('names the UTC day of a trade without its time', () => {
    expect(formatShortDay('2026-10-16T21:30:00.000Z')).toMatch(/^Fri,? 16 Oct$/)
  })

  it('reads a late trade on its UTC day, not the next local one', () => {
    expect(formatShortDay('2026-10-16T23:59:00.000Z')).toMatch(/^Fri,? 16 Oct$/)
  })

  it('has nothing to say about an unreadable time', () => {
    expect(formatShortDay('not a date')).toBeNull()
  })
})

describe('formatSince', () => {
  it('gives the full stamp and the short day of the same UTC instant', () => {
    expect(formatSince('2026-10-16T23:30:00.000Z')).toEqual({
      stamp: expect.stringMatching(/^Fri,? 16 Oct, 23:30 UTC$/),
      day: expect.stringMatching(/^Fri,? 16 Oct$/),
    })
  })

  it('has nothing to say about an unreadable time', () => {
    expect(formatSince('not a date')).toBeNull()
  })
})
