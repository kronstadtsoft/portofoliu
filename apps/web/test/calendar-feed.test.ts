import { describe, expect, it } from 'vitest'
import { feedEvents, icsOf } from '../app/lib/calendar-feed'

const event = {
  id: 7,
  title: 'Q4 results; call, 10:00',
  date: '2026-12-31T00:00:00.000Z',
  type: 'earnings',
  done: false,
  updatedAt: '2026-12-24T09:30:15.000Z',
}

const linesOf = (events: readonly unknown[]): readonly string[] =>
  icsOf(feedEvents({ events })).split('\r\n')

describe('the calendar as an iCalendar file', () => {
  it('gives each event its whole day', () => {
    const lines = linesOf([event])
    expect(lines.slice(0, 2)).toEqual(['BEGIN:VCALENDAR', 'VERSION:2.0'])
    expect(lines.slice(-2)).toEqual(['END:VCALENDAR', ''])
    expect(lines).toEqual(
      expect.arrayContaining([
        'UID:event-7@portofoliu.app',
        'DTSTAMP:20261224T093015Z',
        'DTSTART;VALUE=DATE:20261231',
        'CATEGORIES:Earnings',
      ]),
    )
  })

  it('escapes a title, so it cannot add lines of its own', () => {
    const lines = linesOf([{ ...event, title: 'a;b,c\\d\r\nBEGIN:VALARM' }])
    expect(lines).toContain('SUMMARY:a\\;b\\,c\\\\d\\nBEGIN:VALARM')
    expect(lines).not.toContain('BEGIN:VALARM')
  })

  it('folds a long line at 75 octets without splitting a character', () => {
    const title = 'Ședință țintă '.repeat(12).trim()
    const file = icsOf(feedEvents({ events: [{ ...event, title }] }))
    const octets = file.split('\r\n').map((line) => new TextEncoder().encode(line).length)
    expect(Math.max(...octets)).toBeLessThanOrEqual(75)
    expect(file.replaceAll('\r\n ', '')).toContain(`SUMMARY:${title}`)
  })

  it('leaves out a year the format cannot hold, and keeps the last one it can', () => {
    const lines = linesOf([
      { ...event, date: '9999-12-31T00:00:00.000Z' },
      { ...event, date: '+010000-01-01T00:00:00.000Z' },
    ])
    expect(lines.filter((line) => line.startsWith('DTSTART'))).toEqual([
      'DTSTART;VALUE=DATE:99991231',
    ])
  })

  it('marks a done event and leaves out one that cannot be read', () => {
    const lines = linesOf([
      { ...event, title: 'Vote', done: true },
      { id: 8, title: 'No day' },
    ])
    expect(lines).toContain('SUMMARY:✓ Vote')
    expect(lines.filter((line) => line === 'BEGIN:VEVENT')).toHaveLength(1)
  })
})
