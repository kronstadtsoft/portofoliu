import { EVENT_TYPE_LABELS, EVENT_TYPES, type EventType } from '@portfolio/shared'
import { asNumber, asRecord, asText } from './cms-json'
import { type Draft, dateInputValue, dayToIso, EDITED_FROM, orNull, textOf } from './ledger-fields'
import type { FieldErrors } from './payload-errors'
import type { SelectGroup, SelectOption } from './select-options'

const LINKED_TYPES: ReadonlySet<EventType> = new Set<EventType>([
  'earnings',
  'ex-dividend',
  'agm',
  'guidance',
])

export const SUBJECT_HINT =
  'Earnings, ex-dividend, AGM and guidance belong to something — name the holding or the note they concern.'

export const NOT_LINKED: SelectOption = { value: '', label: 'Nothing in particular' }

export const TYPE_OPTIONS: readonly SelectOption[] = EVENT_TYPES.map((type) => ({
  value: type,
  label: EVENT_TYPE_LABELS[type],
}))

export function eventTypeOf(value: string): EventType {
  return EVENT_TYPES.includes(value as EventType) ? (value as EventType) : 'custom'
}

interface Subject {
  readonly holding: number | null
  readonly research: number | null
}

const NO_SUBJECT: Subject = { holding: null, research: null }

export function parseSubject(raw: string): Subject {
  const separator = raw.indexOf(':')
  const id = Number(raw.slice(separator + 1))
  if (separator < 0 || !Number.isInteger(id) || id <= 0) {
    return NO_SUBJECT
  }
  const kind = raw.slice(0, separator)
  if (kind === 'holding') {
    return { holding: id, research: null }
  }
  return kind === 'research' ? { holding: null, research: id } : NO_SUBJECT
}

function relationId(value: unknown): number | null {
  return asNumber(value) ?? asNumber(asRecord(value)?.['id'])
}

export function subjectValue(doc: Record<string, unknown>): string {
  const holding = relationId(doc['holding'])
  if (holding !== null) {
    return `holding:${holding}`
  }
  const research = relationId(doc['research'])
  return research === null ? '' : `research:${research}`
}

export function eventDraft(doc: Record<string, unknown>): Draft {
  return {
    title: asText(doc['title']) ?? '',
    date: dateInputValue(asText(doc['date'])),
    type: asText(doc['type']) ?? 'custom',
    subject: subjectValue(doc),
    notes: asText(doc['notes']) ?? '',
    [EDITED_FROM]: asText(doc['updatedAt']) ?? '',
  }
}

export interface SubjectGroups {
  readonly holdings: readonly SelectOption[]
  readonly research: readonly SelectOption[]
}

export function subjectGroups(
  holdings: readonly {
    readonly id: number
    readonly name: string
    readonly closedAt: string | null
  }[],
  research: readonly { readonly id: number; readonly company: string }[],
): SubjectGroups {
  return {
    holdings: holdings.map((holding) => ({
      value: `holding:${holding.id}`,
      label: holding.closedAt === null ? holding.name : `${holding.name} (closed)`,
    })),
    research: research.map((note) => ({
      value: `research:${note.id}`,
      label: note.company,
    })),
  }
}

export function selectGroupsOf(subjects: SubjectGroups): readonly SelectGroup[] {
  return [
    { label: 'Holdings', options: subjects.holdings },
    { label: 'Research notes', options: subjects.research },
  ]
}

export interface EventInput {
  readonly body: Record<string, unknown>
  readonly fields: FieldErrors
  readonly day: string
}

export function eventInput(form: FormData): EventInput {
  const title = textOf(form, 'title')
  const day = textOf(form, 'date')
  const type = eventTypeOf(textOf(form, 'type'))
  const subject = parseSubject(textOf(form, 'subject'))
  const fields: Record<string, string> = {}

  if (title === '') {
    fields['title'] = 'Give the event a name.'
  }
  if (dayToIso(day) === null) {
    fields['date'] = 'Pick the day this event belongs to.'
  }
  if (LINKED_TYPES.has(type) && subject.holding === null && subject.research === null) {
    fields['subject'] =
      `${EVENT_TYPE_LABELS[type]} events belong to something — link a holding or a research note.`
  }

  return {
    fields,
    day,
    body: {
      title,
      date: dayToIso(day),
      type,
      holding: subject.holding,
      research: subject.research,
      notes: orNull(textOf(form, 'notes')),
      done: form.get('done') === 'true',
    },
  }
}

export function monthOf(day: string): string {
  return day.slice(0, 'YYYY-MM'.length)
}

export function eventMonthHref(day: string, saved: string, id: number | null): string {
  const month = monthOf(day)
  const params = new URLSearchParams()
  if (month !== '') {
    params.set('month', month)
  }
  params.set('saved', saved)
  if (id !== null) {
    params.set('id', String(id))
  }
  return `/calendar?${params.toString()}`
}
