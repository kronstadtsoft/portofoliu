import { EVENT_TYPES, type EventType, eventRepeatOf } from '@portfolio/shared'
import type { CalendarDayView, RelatedLink, UpcomingEventView } from '../components/calendar-grid'
import { t } from '../i18n/text'
import { asFlag, asNumber, asRecord, asText, docsOf } from './cms-json'
import { formatDayLong, formatMonth } from './formats'

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/

const MIN_YEAR = 1970

const MAX_YEAR = 2999

const MIN_MONTH = 1

const MAX_MONTH = 12

export const UPCOMING_LIMIT = 10

const WEEK_LENGTH = 7

export interface MonthRef {
  readonly year: number
  readonly month: number
}

export function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10)
}

export function monthKey(year: number, month: number): string {
  const shifted = new Date(Date.UTC(year, month, 1))
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`
}

export function parseMonth(raw: string | null, today: Date): MonthRef {
  const fallback = { year: today.getUTCFullYear(), month: today.getUTCMonth() }
  const match = raw === null ? null : MONTH_PATTERN.exec(raw)
  if (match === null) {
    return fallback
  }
  const year = Number(match[1])
  const month = Number(match[2])
  if (year < MIN_YEAR || year > MAX_YEAR || month < MIN_MONTH || month > MAX_MONTH) {
    return fallback
  }
  return { year, month: month - 1 }
}

export function parseType(raw: string | null): EventType | null {
  return EVENT_TYPES.includes(raw as EventType) ? (raw as EventType) : null
}

export function monthWindow(ref: MonthRef): { start: string; end: string } {
  return {
    start: new Date(Date.UTC(ref.year, ref.month, 1)).toISOString(),
    end: new Date(Date.UTC(ref.year, ref.month + 1, 1)).toISOString(),
  }
}

export interface EventParsed extends UpcomingEventView {
  readonly iso: string
}

function relatedOf(record: Record<string, unknown>): RelatedLink | null {
  const holding = asRecord(record['holding'])
  const holdingName = asText(holding?.['name'])
  if (holdingName !== null) {
    return { to: '/holdings', label: holdingName }
  }
  const research = asRecord(record['research'])
  const researchId = asNumber(research?.['id'])
  if (research !== null && researchId !== null) {
    return {
      to: `/research/${researchId}`,
      label: asText(research['company']) ?? t('Research note'),
    }
  }
  return null
}

export function readEvents(body: unknown): readonly EventParsed[] {
  return docsOf(body).flatMap((record) => {
    const id = asNumber(record['id'])
    const title = asText(record['title'])
    const raw = asText(record['date'])
    const parsed = raw === null ? null : new Date(raw)
    if (id === null || title === null || parsed === null || Number.isNaN(parsed.getTime())) {
      return []
    }
    const iso = isoDay(parsed)
    return [
      {
        id,
        title,
        type: asText(record['type']) ?? 'custom',
        done: asFlag(record['done']),
        iso,
        date: formatDayLong(raw) ?? iso,
        notes: asText(record['notes']),
        repeats: eventRepeatOf(record['repeats']),
        related: relatedOf(record),
      },
    ]
  })
}

/** The phone reads the notes too, to put an event in the calendar of the device. */
export interface DayParsed extends CalendarDayView {
  readonly events: readonly EventParsed[]
}

function buildDays(ref: MonthRef, todayIso: string, events: readonly EventParsed[]): DayParsed[] {
  const byDay = new Map<string, EventParsed[]>()
  for (const event of events) {
    const bucket = byDay.get(event.iso) ?? []
    bucket.push(event)
    byDay.set(event.iso, bucket)
  }
  const key = monthKey(ref.year, ref.month)
  const offset = (new Date(Date.UTC(ref.year, ref.month, 1)).getUTCDay() + 6) % WEEK_LENGTH
  const length = new Date(Date.UTC(ref.year, ref.month + 1, 0)).getUTCDate()
  const cells = Math.ceil((offset + length) / WEEK_LENGTH) * WEEK_LENGTH
  const days: DayParsed[] = []
  for (let index = 0; index < cells; index += 1) {
    const date = new Date(Date.UTC(ref.year, ref.month, index + 1 - offset))
    const iso = isoDay(date)
    days.push({
      iso,
      label: String(date.getUTCDate()),
      inMonth: monthKey(date.getUTCFullYear(), date.getUTCMonth()) === key,
      isToday: iso === todayIso,
      events: byDay.get(iso) ?? [],
    })
  }
  return days
}

export interface CalendarInput {
  readonly ref: MonthRef
  readonly type: EventType | null
  readonly now: Date
  readonly gridBody: unknown
  readonly upcomingBody: unknown
  readonly totalCount: number
}

export function shapeCalendar(input: CalendarInput) {
  const { ref, now } = input
  const todayIso = isoDay(now)
  const monthEvents = readEvents(input.gridBody)
  const days = buildDays(ref, todayIso, monthEvents)

  return {
    type: input.type,
    days,
    month: monthKey(ref.year, ref.month),
    monthLabel: formatMonth(new Date(Date.UTC(ref.year, ref.month, 1))),
    previousMonth: monthKey(ref.year, ref.month - 1),
    nextMonth: monthKey(ref.year, ref.month + 1),
    thisMonth: monthKey(now.getUTCFullYear(), now.getUTCMonth()),
    monthCount: monthEvents.length,
    totalCount: input.totalCount,
    upcoming: readEvents(input.upcomingBody).slice(0, UPCOMING_LIMIT),
  }
}
