import { describe, expect, it } from 'vitest'
import { canonicalTimeZone, isTimeZone, timeZoneNames } from '../src/time'

describe('time zone names', () => {
  it('accepts every name on the list, UTC included, as stored', () => {
    expect(timeZoneNames().filter((zone) => !isTimeZone(zone))).toEqual([])
  })

  it.each(['+02:00', 'GMT+2', 'europe/bucharest', 'utc', 'Etc/UTC', 'Mars/Olympus_Mons', ''])(
    'refuses %s',
    (zone) => {
      expect(isTimeZone(zone)).toBe(false)
      expect(canonicalTimeZone(zone)).toBeNull()
    },
  )

  it('gives the name the runtime itself uses', () => {
    expect(canonicalTimeZone('Europe/Bucharest')).toBe('Europe/Bucharest')
    expect(canonicalTimeZone('UTC')).toBe('UTC')
  })
})
