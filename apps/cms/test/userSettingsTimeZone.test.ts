import { canonicalTimeZone } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { TIME_ZONE_REFUSED, UserSettings } from '../src/collections/UserSettings'

const timeZone = UserSettings.fields.find(
  (field) => 'name' in field && field.name === 'timeZone',
) as unknown as {
  defaultValue: unknown
  hooks: { beforeValidate: [(args: { value: unknown }) => unknown] }
  validate: (value: unknown) => true | string
}
const normalise = (value: unknown): unknown => timeZone.hooks.beforeValidate[0]({ value })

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

  it.each([
    ['asia/kolkata', 'Asia/Kolkata'],
    ['utc', 'UTC'],
    ['US/Eastern', 'America/New_York'],
  ])('stores %s under the name on the list', (given, alias) => {
    const stored = normalise(given)
    expect(stored).toBe(canonicalTimeZone(alias))
    expect(timeZone.validate(stored)).toBe(true)
  })

  it('leaves an offset for the validator to refuse', () => {
    expect(timeZone.validate(normalise('+02:00'))).toBe(TIME_ZONE_REFUSED)
  })
})
