import { describe, expect, it } from 'vitest'
import { canonicalTimeZone, isTimeZone, timeZoneNames } from '../src/time'

describe('time zone names', () => {
  it('accepts every name on the list, UTC included, as stored', () => {
    expect(timeZoneNames().filter((zone) => !isTimeZone(zone))).toEqual([])
  })

  it.each(['+02:00', 'GMT+2', 'Etc/GMT-2', 'EST5EDT', 'Mars/Olympus_Mons', ''])(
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

  it.each([
    'Asia/Kolkata',
    'asia/kolkata',
    'europe/bucharest',
    'Europe/Kyiv',
    'US/Eastern',
    'utc',
    'Etc/UTC',
  ])('accepts %s under the name on the list', (zone) => {
    const canonical = canonicalTimeZone(zone)
    expect(canonical).not.toBeNull()
    expect(timeZoneNames()).toContain(canonical)
    expect(isTimeZone(canonical as string)).toBe(true)
  })
})
