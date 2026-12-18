import { describe, expect, it } from 'vitest'
import { CLOSE_DATE_AHEAD, CLOSE_DATE_NOT_A_DAY, closeDateProblem } from '../src/closeDate'

const NOW = new Date('2026-12-17T22:30:00.000Z')

describe('closeDateProblem', () => {
  it.each([
    ['2026-12-17T00:00:00.000Z', 'today in UTC'],
    ['2026-12-18T00:00:00.000Z', 'tomorrow in UTC, already today east of UTC'],
    ['2020-02-29T00:00:00.000Z', 'a leap day'],
    ['1999-01-01', 'a bare day'],
  ])('accepts %s (%s)', (value) => {
    expect(closeDateProblem(value, NOW)).toBeNull()
  })

  it('accepts a Date', () => {
    expect(closeDateProblem(new Date('2026-12-01T00:00:00.000Z'), NOW)).toBeNull()
  })

  it.each([
    '2026-02-30T00:00:00.000Z',
    '2026-13-01T00:00:00.000Z',
    '2021-02-29',
    'yesterday',
    '',
    null,
    42,
  ])('refuses %s as not a calendar day', (value) => {
    expect(closeDateProblem(value, NOW)).toBe(CLOSE_DATE_NOT_A_DAY)
  })

  it.each(['2026-12-19T00:00:00.000Z', '2099-01-01T00:00:00.000Z'])(
    'refuses %s as a day that has not come yet anywhere',
    (value) => {
      expect(closeDateProblem(value, NOW)).toBe(CLOSE_DATE_AHEAD)
    },
  )
})
