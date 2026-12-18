import { describe, expect, it } from 'vitest'
import { TIME_ZONE_REFUSED, UserSettings } from '../src/collections/UserSettings'

const timeZone = UserSettings.fields.find(
  (field) => 'name' in field && field.name === 'timeZone',
) as unknown as { defaultValue: unknown; validate: (value: unknown) => true | string }

describe('user-settings timeZone', () => {
  it('defaults to Bucharest', () => {
    expect(timeZone.defaultValue).toBe('Europe/Bucharest')
  })

  it.each(['America/New_York', 'Asia/Tokyo', 'UTC', 'Europe/Bucharest'])('accepts %s', (zone) => {
    expect(timeZone.validate(zone)).toBe(true)
  })

  it.each(['', 'Mars/Olympus_Mons', 'GMT+2:00', '+02:00', 'europe/bucharest', 'utc', 42, null])(
    'refuses %s',
    (zone) => {
      expect(timeZone.validate(zone)).toBe(TIME_ZONE_REFUSED)
    },
  )
})
