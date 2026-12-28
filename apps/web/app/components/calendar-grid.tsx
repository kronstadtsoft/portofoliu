import { EVENT_TYPE_LABELS, EVENT_TYPES, type EventType } from '@portfolio/shared'
import { Link } from 'react-router'
import { counted, phrase, said, t } from '../i18n/text'

const WEEKDAYS = [
  phrase('Mon'),
  phrase('Tue'),
  phrase('Wed'),
  phrase('Thu'),
  phrase('Fri'),
  phrase('Sat'),
  phrase('Sun'),
] as const

const TYPE_COLORS: Record<EventType, string> = {
  earnings: 'var(--color-cat-1)',
  'ex-dividend': 'var(--color-cat-2)',
  agm: 'var(--color-cat-3)',
  guidance: 'var(--color-cat-4)',
  checkpoint: 'var(--color-cat-5)',
  macro: 'var(--color-cat-6)',
  custom: 'var(--color-cat-6)',
}

export function typeColor(type: string): string {
  return TYPE_COLORS[type as EventType] ?? 'var(--color-cat-6)'
}

export function typeLabel(type: string): string {
  return said(EVENT_TYPE_LABELS[type as EventType] ?? type)
}

export function calendarHref(month: string, type: EventType | null): string {
  const params = new URLSearchParams({ month })
  if (type !== null) {
    params.set('type', type)
  }
  return `/calendar?${params.toString()}`
}

export interface RelatedLink {
  readonly to: string
  readonly label: string
}

export interface CalendarEventView {
  readonly id: number
  readonly title: string
  readonly type: string
  readonly done: boolean
}

export interface UpcomingEventView extends CalendarEventView {
  readonly date: string
  readonly notes: string | null
  readonly related: RelatedLink | null
}

export interface CalendarDayView {
  readonly iso: string
  readonly label: string
  readonly inMonth: boolean
  readonly isToday: boolean
  readonly events: readonly CalendarEventView[]
}

export function TypeDot({ type }: { type: string }) {
  return (
    <span
      aria-hidden={true}
      className="size-1.5 shrink-0 rounded-full"
      style={{ background: typeColor(type) }}
    />
  )
}

export function TypeChip({ type }: { type: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-hairline px-2 py-0.5 text-[11px] text-ink-soft">
      <TypeDot type={type} />
      {typeLabel(type)}
    </span>
  )
}

function dayNumberClass(day: CalendarDayView): string {
  const base = 'tnum inline-grid size-5 place-items-center font-mono text-[11px]'
  if (day.isToday) {
    return `${base} rounded-full bg-accent text-on-accent`
  }
  return `${base} ${day.inMonth ? 'text-ink-soft' : 'text-ink-faint'}`
}

const DOTS_SHOWN = 4

function DayDots({ events }: { events: readonly CalendarEventView[] }) {
  const crowded = events.length > DOTS_SHOWN
  const shown = crowded ? events.slice(0, DOTS_SHOWN - 1) : events
  return (
    <p className="mt-1 flex flex-wrap gap-0.5 sm:hidden">
      {shown.map((event) => (
        <span key={event.id} className={`inline-flex ${event.done ? 'opacity-40' : ''}`}>
          <TypeDot type={event.type} />
        </span>
      ))}
      {crowded ? (
        <span className="font-mono text-[9px] leading-none text-ink-faint">
          +{events.length - (DOTS_SHOWN - 1)}
        </span>
      ) : null}
    </p>
  )
}

export function eventHref(id: number): string {
  return `/calendar/${id}/edit`
}

function AddOnDay({ day, className }: { day: CalendarDayView; className: string }) {
  return (
    <Link
      to={`/calendar/new?date=${day.iso}`}
      aria-label={t('Add an event on {iso}', { iso: day.iso })}
      className={`focus-inset absolute top-1 right-1 grid size-5 place-items-center rounded-sm text-sm leading-none text-ink-faint opacity-0 transition-opacity hover:bg-accent-wash hover:text-accent focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:size-6 pointer-coarse:text-base pointer-coarse:opacity-100 max-sm:pointer-coarse:inset-0 max-sm:pointer-coarse:size-auto max-sm:pointer-coarse:place-items-end max-sm:pointer-coarse:rounded-none max-sm:pointer-coarse:p-1 max-sm:pointer-coarse:hover:bg-transparent ${className}`}
    >
      +
    </Link>
  )
}

/** The anchor of a day in the list under the grid, where a phone shows the names of its events. */
const dayAnchor = (iso: string): string => `day-${iso}`

/** A phone has no room for events in the grid, so there the day leads to them in the list. */
function EventsOnDay({ day }: { day: CalendarDayView }) {
  return (
    <a href={`#${dayAnchor(day.iso)}`} className="focus-inset absolute inset-0 sm:hidden">
      <span className="sr-only">
        {t('{count} on {iso}', {
          count: counted(day.events.length, 'event', 'events'),
          iso: day.iso,
        })}
      </span>
    </a>
  )
}

function DayCell({ day }: { day: CalendarDayView }) {
  const listed = day.inMonth && day.events.length > 0
  return (
    <div
      className={`group relative min-h-12 border-r border-b border-hairline p-1 sm:min-h-24 sm:p-1.5 ${day.inMonth ? '' : 'bg-paper/60'}`}
    >
      <span className={dayNumberClass(day)}>{day.label}</span>
      {listed ? <EventsOnDay day={day} /> : null}
      <AddOnDay day={day} className={listed ? 'max-sm:hidden' : ''} />
      {day.events.length > 0 ? (
        <>
          <ul className="mt-1 space-y-1 max-sm:hidden">
            {day.events.map((event) => (
              <li key={event.id}>
                <Link
                  to={eventHref(event.id)}
                  title={`${typeLabel(event.type)} — ${event.title}`}
                  className={`flex items-center gap-1 rounded-sm border border-hairline bg-surface px-1 py-0.5 text-[10px] leading-tight transition-colors hover:border-accent ${
                    event.done ? 'text-ink-faint line-through' : 'text-ink-soft'
                  }`}
                >
                  <TypeDot type={event.type} />
                  <span className="truncate">{event.title}</span>
                </Link>
              </li>
            ))}
          </ul>
          <DayDots events={day.events} />
        </>
      ) : null}
    </div>
  )
}

export function MonthGrid({ days, label }: { days: readonly CalendarDayView[]; label: string }) {
  return (
    <section
      aria-label={label}
      className="overflow-hidden rounded-md border-t border-l border-hairline max-sm:-mx-5 max-sm:rounded-none max-sm:border-l-0"
    >
      <div className="grid grid-cols-7">
        {WEEKDAYS.map((weekday) => (
          <div
            key={weekday}
            className="border-r border-b border-hairline bg-surface px-1.5 py-2 text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint"
          >
            <span className="sm:hidden">{said(weekday)[0]}</span>
            <span className="max-sm:hidden">{said(weekday)}</span>
          </div>
        ))}
        {days.map((day) => (
          <DayCell key={day.iso} day={day} />
        ))}
      </div>
    </section>
  )
}

function weekdayOf(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`)
  return said(WEEKDAYS[(date.getUTCDay() + 6) % WEEKDAYS.length] ?? '')
}

export function MonthList({ days }: { days: readonly CalendarDayView[] }) {
  const filled = days.filter((day) => day.inMonth && day.events.length > 0)
  if (filled.length === 0) {
    return null
  }
  return (
    <ul className="divide-y divide-hairline">
      {filled.flatMap((day) =>
        day.events.map((event, index) => (
          <li
            key={event.id}
            id={index === 0 ? dayAnchor(day.iso) : undefined}
            className="flex scroll-mt-20 items-baseline gap-3 py-2 target:bg-accent-wash"
          >
            <span className="tnum w-12 shrink-0 font-mono text-xs text-ink-faint">
              {index === 0 ? `${weekdayOf(day.iso)} ${day.label}` : ''}
            </span>
            <span className="inline-flex shrink-0 self-center">
              <TypeDot type={event.type} />
            </span>
            <Link
              to={eventHref(event.id)}
              className={`text-sm underline-offset-2 hover:underline ${event.done ? 'text-ink-faint line-through' : ''}`}
            >
              {event.title}
            </Link>
          </li>
        )),
      )}
    </ul>
  )
}

const STEP_CLASS =
  'rounded-md border border-hairline px-2.5 py-1 text-sm text-ink-soft transition-colors hover:border-ink-faint hover:text-ink'

export function MonthNav({
  month,
  previousMonth,
  nextMonth,
  thisMonth,
  type,
}: {
  month: string
  previousMonth: string
  nextMonth: string
  thisMonth: string
  type: EventType | null
}) {
  return (
    <div className="flex items-center gap-1">
      <Link
        to={calendarHref(previousMonth, type)}
        aria-label={t('Previous month')}
        className={STEP_CLASS}
      >
        ←
      </Link>
      <Link to={calendarHref(nextMonth, type)} aria-label={t('Next month')} className={STEP_CLASS}>
        →
      </Link>
      {month === thisMonth ? null : (
        <Link
          to={calendarHref(thisMonth, type)}
          className="ml-1 rounded-md px-2 py-1 text-sm text-accent underline-offset-2 hover:underline"
        >
          {t('Today')}
        </Link>
      )}
    </div>
  )
}

function filterClass(active: boolean): string {
  return active
    ? 'rounded-full bg-accent-wash px-2.5 py-1 text-[11px] font-medium text-accent'
    : 'rounded-full px-2.5 py-1 text-[11px] text-ink-faint transition-colors hover:text-ink-soft'
}

export function TypeFilter({ month, type }: { month: string; type: EventType | null }) {
  return (
    <nav aria-label={t('Filter by event type')} className="-mx-2.5 flex flex-wrap items-center">
      <Link to={calendarHref(month, null)} className={filterClass(type === null)}>
        {t('All')}
      </Link>
      {EVENT_TYPES.map((candidate) => (
        <Link
          key={candidate}
          to={calendarHref(month, candidate)}
          className={filterClass(type === candidate)}
        >
          {said(EVENT_TYPE_LABELS[candidate])}
        </Link>
      ))}
    </nav>
  )
}
