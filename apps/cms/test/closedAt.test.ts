import { CLOSE_DATE_AHEAD, CLOSE_DATE_NOT_A_DAY } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { Holdings } from '../src/collections/Holdings'

type Validate = (value: unknown, options: { previousValue?: unknown }) => true | string

const closedAt = Holdings.fields.find(
  (field) => 'name' in field && field.name === 'closedAt',
) as unknown as { validate: Validate }

describe('holdings.closedAt', () => {
  it('accepts clearing the date and an ordinary past day', () => {
    expect(closedAt.validate(null, {})).toBe(true)
    expect(closedAt.validate('2025-03-14T00:00:00.000Z', {})).toBe(true)
  })

  it('refuses a day the calendar does not have, which a date input would never send', () => {
    expect(closedAt.validate('2026-02-30T00:00:00.000Z', {})).toBe(CLOSE_DATE_NOT_A_DAY)
  })

  it('refuses a day that has not come yet', () => {
    expect(closedAt.validate('2099-01-01T00:00:00.000Z', {})).toBe(CLOSE_DATE_AHEAD)
  })

  it('leaves a stored date alone when another field is edited', () => {
    const stored = '2099-01-01T00:00:00.000Z'
    expect(closedAt.validate(stored, { previousValue: stored })).toBe(true)
  })
})
