import { EVENT_TYPE_LABELS, type EventType, WEB_ORIGIN } from '@portfolio/shared'
import { asFlag, asNumber, asRecord, asText, docsOf } from './cms-json'
import { formatDayOf } from './formats'

/** The address calendar apps read. The secret is in the query, which the logs leave out. */
export const feedUrl = (origin: string, token: string): string => `${origin}/feed.ics?key=${token}`

export interface FeedEvent {
  readonly id: number
  readonly title: string
  readonly date: Date
  readonly type: string
  readonly done: boolean
  readonly changed: Date
}

/** Where Settings keeps the link, for a page that leads there. */
export const CALENDAR_LINK_ID = 'calendar-link'

/** RFC 5545 ends a content line at 75 octets; the rest goes on lines that begin with a space. */
const LINE_OCTETS = 75

/** The format has four digits for a year. */
const LAST_YEAR = 9999

const CRLF = '\r\n'

const dayOf = (raw: unknown): Date | null => {
  const text = asText(raw)
  const at = text === null ? null : new Date(text)
  return at === null || Number.isNaN(at.getTime()) ? null : at
}

export function feedEvents(body: unknown): readonly FeedEvent[] {
  const events = asRecord(body)?.['events']
  return (Array.isArray(events) ? events : []).flatMap((entry: unknown) => {
    const record = asRecord(entry)
    const id = asNumber(record?.['id'])
    const title = asText(record?.['title'])
    const date = dayOf(record?.['date'])
    if (
      record === null ||
      id === null ||
      title === null ||
      date === null ||
      date.getUTCFullYear() > LAST_YEAR
    ) {
      return []
    }
    return [
      {
        id,
        title,
        date,
        type: asText(record['type']) ?? 'custom',
        done: asFlag(record['done']),
        changed: dayOf(record['updatedAt']) ?? date,
      },
    ]
  })
}

const escaped = (text: string): string =>
  text
    .replace(/\\/gu, '\\\\')
    .replace(/\r\n|\r|\n/gu, '\\n')
    .replace(/[;,]/gu, (mark) => `\\${mark}`)

const encoder = new TextEncoder()

function folded(line: string): string {
  const parts: string[] = []
  let part = ''
  let octets = 0
  for (const character of line) {
    const size = encoder.encode(character).length
    if (octets + size > LINE_OCTETS) {
      parts.push(part)
      part = ' '
      octets = 1
    }
    part += character
    octets += size
  }
  return [...parts, part].join(CRLF)
}

const icsDay = (at: Date): string => at.toISOString().slice(0, 10).replaceAll('-', '')

const icsInstant = (at: Date): string => `${at.toISOString().slice(0, 19).replace(/[-:]/gu, '')}Z`

function eventLines(event: FeedEvent): readonly string[] {
  const label = EVENT_TYPE_LABELS[event.type as EventType] ?? event.type
  return [
    'BEGIN:VEVENT',
    `UID:event-${event.id}@portofoliu.app`,
    `DTSTAMP:${icsInstant(event.changed)}`,
    `LAST-MODIFIED:${icsInstant(event.changed)}`,
    // With no end, an all-day event lasts its one day.
    `DTSTART;VALUE=DATE:${icsDay(event.date)}`,
    `SUMMARY:${escaped(event.done ? `✓ ${event.title}` : event.title)}`,
    `CATEGORIES:${escaped(label)}`,
    `URL:${WEB_ORIGIN}/calendar/${event.id}/edit`,
    // An all-day marker does not make the member busy.
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ]
}

/** The calendar as an iCalendar file, which Apple, Google and Outlook calendars subscribe to. */
export function icsOf(events: readonly FeedEvent[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Portofoliu//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Portofoliu',
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    'X-PUBLISHED-TTL:PT12H',
    ...events.flatMap(eventLines),
    'END:VCALENDAR',
  ]
  return `${lines.map(folded).join(CRLF)}${CRLF}`
}

export interface CalendarLink {
  readonly since: string | null
}

/** The member's link, if there is one. */
export function calendarLinkOf(page: unknown, timeZone: string): CalendarLink | null {
  const [row] = docsOf(page)
  // A replacement keeps the row, so its last change is when the link in use was made.
  return row === undefined ? null : { since: formatDayOf(asText(row['updatedAt']), timeZone) }
}
