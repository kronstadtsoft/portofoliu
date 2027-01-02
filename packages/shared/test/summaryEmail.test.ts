import { describe, expect, it } from 'vitest'
import { type SummaryEmail, summaryEmailDay } from '../src'

describe('summaryEmailDay', () => {
  it.each<[string, SummaryEmail, string, string, string | null]>([
    ['Monday at eight', 'weekly', '2027-01-04T06:00:00Z', 'Europe/Bucharest', '2027-01-04'],
    ['Monday before eight', 'weekly', '2027-01-04T05:59:00Z', 'Europe/Bucharest', null],
    ['late on Monday', 'weekly', '2027-01-04T21:30:00Z', 'Europe/Bucharest', '2027-01-04'],
    ['Tuesday there', 'weekly', '2027-01-04T22:30:00Z', 'Europe/Bucharest', null],
    [
      'Monday there, Tuesday in UTC',
      'weekly',
      '2027-01-05T01:00:00Z',
      'America/New_York',
      '2027-01-04',
    ],
    ['summer time', 'weekly', '2027-07-05T05:00:00Z', 'Europe/Bucharest', '2027-07-05'],
    ['the first', 'monthly', '2027-02-01T08:00:00Z', 'UTC', '2027-02-01'],
    ['a Monday that is not the first', 'monthly', '2027-02-08T08:00:00Z', 'UTC', null],
  ])('%s', (_when, every, now, timeZone, day) => {
    expect(summaryEmailDay(every, new Date(now), timeZone)).toBe(day)
  })
})
