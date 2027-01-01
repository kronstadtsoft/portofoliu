import { describe, expect, it } from 'vitest'
import {
  eventDraft,
  eventInput,
  eventMonthHref,
  monthOf,
  parseSubject,
  subjectGroups,
  subjectValue,
} from '../app/lib/event-fields'

const formOf = (values: Record<string, string>): FormData => {
  const form = new FormData()
  for (const [key, value] of Object.entries(values)) {
    form.set(key, value)
  }
  return form
}

const filled = (overrides: Record<string, string> = {}): FormData =>
  formOf({
    title: 'Apple Q4 earnings',
    date: '2026-10-29',
    type: 'checkpoint',
    subject: '',
    notes: '',
    ...overrides,
  })

describe('parseSubject', () => {
  it('reads either side of the pair', () => {
    expect(parseSubject('holding:12')).toEqual({ holding: 12, research: null })
    expect(parseSubject('research:7')).toEqual({ holding: null, research: 7 })
  })

  it('refuses anything that is not one of the two kinds', () => {
    expect(parseSubject('')).toEqual({ holding: null, research: null })
    expect(parseSubject('users:1')).toEqual({ holding: null, research: null })
    expect(parseSubject('holding:0')).toEqual({ holding: null, research: null })
    expect(parseSubject('holding:abc')).toEqual({ holding: null, research: null })
    expect(parseSubject('holding')).toEqual({ holding: null, research: null })
  })
})

describe('subjectValue', () => {
  it('reads a relation given as an id and as a document', () => {
    expect(subjectValue({ holding: 4, research: null })).toBe('holding:4')
    expect(subjectValue({ holding: null, research: { id: 9 } })).toBe('research:9')
    expect(subjectValue({})).toBe('')
  })

  it('prefers the holding when a row somehow carries both', () => {
    expect(subjectValue({ holding: 4, research: 9 })).toBe('holding:4')
  })
})

describe('eventInput', () => {
  it('builds the body a linked event needs', () => {
    const { body, fields, day } = eventInput(
      filled({
        type: 'earnings',
        subject: 'research:3',
        notes: 'Before the open.',
        repeats: 'quarterly',
      }),
    )
    expect(fields).toEqual({})
    expect(day).toBe('2026-10-29')
    expect(body).toEqual({
      title: 'Apple Q4 earnings',
      date: '2026-10-29T00:00:00.000Z',
      type: 'earnings',
      holding: null,
      research: 3,
      notes: 'Before the open.',
      done: false,
      repeats: 'quarterly',
    })
  })

  it('asks for a subject only for the four types that need one', () => {
    for (const type of ['earnings', 'ex-dividend', 'agm', 'guidance']) {
      expect(eventInput(filled({ type })).fields['subject']).toContain('link a holding')
    }
    for (const type of ['checkpoint', 'macro', 'custom']) {
      expect(eventInput(filled({ type })).fields['subject']).toBeUndefined()
    }
  })

  it('accepts a holding as the subject just as well as a note', () => {
    expect(eventInput(filled({ type: 'agm', subject: 'holding:2' })).fields).toEqual({})
  })

  it('names an empty title and an unparseable day', () => {
    const { fields } = eventInput(filled({ title: ' ', date: '29/10/2026' }))
    expect(fields['title']).toBe('Give the event a name.')
    expect(fields['date']).toBe('Pick the day this event belongs to.')
  })

  it('falls back to a custom event when the type is not one we know', () => {
    expect(eventInput(filled({ type: 'birthday' })).body['type']).toBe('custom')
  })

  it('carries the done flag through', () => {
    expect(eventInput(filled({ done: 'true' })).body['done']).toBe(true)
    expect(eventInput(filled()).body['done']).toBe(false)
  })
})

describe('eventDraft', () => {
  it('turns a stored event back into form values', () => {
    expect(
      eventDraft({
        title: 'AGM',
        date: '2026-05-04T00:00:00.000Z',
        type: 'agm',
        holding: { id: 6 },
        notes: null,
        repeats: 'yearly',
        updatedAt: '2026-05-01T08:00:00.000Z',
      }),
    ).toEqual({
      title: 'AGM',
      date: '2026-05-04',
      type: 'agm',
      subject: 'holding:6',
      notes: '',
      repeats: 'yearly',
      updatedAt: '2026-05-01T08:00:00.000Z',
    })
  })
})

describe('subjectGroups', () => {
  it('marks a closed position and keeps the note titles plain', () => {
    expect(
      subjectGroups(
        [
          { id: 1, name: 'Vanguard', closedAt: null },
          { id: 2, name: 'Old cash', closedAt: '2026-01-01T00:00:00.000Z' },
        ],
        [{ id: 3, company: 'ASML' }],
      ),
    ).toEqual({
      holdings: [
        { value: 'holding:1', label: 'Vanguard', own: true },
        { value: 'holding:2', label: 'Old cash (closed)', own: true },
      ],
      research: [{ value: 'research:3', label: 'ASML', own: true }],
    })
  })
})

describe('the month a redirect lands on', () => {
  it('is the month of the event, not the month that was on screen', () => {
    expect(monthOf('2026-10-29')).toBe('2026-10')
    expect(eventMonthHref('2026-10-29', 'added', 12)).toBe(
      '/calendar?month=2026-10&saved=added&id=12',
    )
    expect(eventMonthHref('2026-10-29', 'deleted', null)).toBe(
      '/calendar?month=2026-10&saved=deleted',
    )
    expect(eventMonthHref('', 'deleted', null)).toBe('/calendar?saved=deleted')
  })
})
