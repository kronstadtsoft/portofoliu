import { EVENT_REPEAT_LABELS } from '@portfolio/shared'
import { data, Form, Link } from 'react-router'
import {
  type CalendarDayView,
  calendarHref,
  eventHref,
  MonthGrid,
  MonthList,
  MonthNav,
  TypeChip,
  TypeFilter,
  type UpcomingEventView,
} from '../components/calendar-grid'
import { ExpectedDividendsSection } from '../components/expected-dividends'
import { RouteErrorBoundary } from '../components/route-error'
import {
  AccentLink,
  ButtonLink,
  EmptyState,
  Notice,
  PageHeading,
  SavedNotice,
} from '../components/ui'
import { rich, said, t } from '../i18n/text'
import {
  isoDay,
  monthWindow,
  parseMonth,
  parseType,
  shapeCalendar,
  UPCOMING_LIMIT,
} from '../lib/calendar-data'
import { readMonthEvents } from '../lib/calendar-data.server'
import { CALENDAR_LINK_ID } from '../lib/calendar-feed'
import { asNumber, asRecord, query } from '../lib/cms-json'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { readExpectedDividends } from '../lib/expected-dividends.server'
import { startOfDayIn } from '../lib/formats'
import { savedOf } from '../lib/ledger-fields'
import { memberTimeZone } from '../lib/member-settings.server'
import {
  failureText,
  isRefusal,
  REFUSAL_FALLBACK,
  readFailure,
  WRITE_FALLBACK,
} from '../lib/payload-errors'
import type { Route } from './+types/calendar'

export function meta() {
  return [{ title: t('Calendar — Portofoliu') }]
}

const ID_PATTERN = /^\d+$/

const FORBIDDEN = 403

const BAD_GATEWAY = 502

/** What a redirect from an event form left behind, read back as one specific line. */
function noticeFor(params: URLSearchParams, days: readonly CalendarDayView[]): string | null {
  const saved = savedOf(params)
  if (saved === null) {
    return null
  }
  if (saved.kind === 'deleted') {
    return t('Deleted the event.')
  }
  const title = days.flatMap((day) => day.events).find((event) => event.id === saved.id)?.title
  if (title === undefined) {
    return null
  }
  return saved.kind === 'added' ? t('Added {title}.', { title }) : t('Updated {title}.', { title })
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const params = new URL(request.url).searchParams
  // Calendar entries are keyed by UTC midnight of their day, so "today" is the member's own day
  // carried on the same key.
  const now = new Date(startOfDayIn(new Date(), await memberTimeZone(context)))
  const ref = parseMonth(params.get('month'), now)
  const type = parseType(params.get('type'))
  const { start, end } = monthWindow(ref)
  const typed = type === null ? {} : { 'where[type][equals]': type }

  const [gridBody, upcomingBody, countBody, expected] = await Promise.all([
    readMonthEvents(cms, { start, end }, typed),
    cms.read(
      `/api/events?${query({
        depth: '1',
        sort: 'date',
        limit: String(UPCOMING_LIMIT),
        'where[date][greater_than_equal]': now.toISOString(),
        ...typed,
      })}`,
    ),
    cms.read(`/api/events?${query({ depth: '0', limit: '1' })}`),
    type === null || type === 'ex-dividend' ? readExpectedDividends(cms, isoDay(now)) : null,
  ])

  const shaped = shapeCalendar({
    ref,
    type,
    now,
    gridBody,
    upcomingBody,
    totalCount: asNumber(asRecord(countBody)?.['totalDocs']) ?? 0,
  })
  return { ...shaped, expected, notice: noticeFor(params, shaped.days) }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const id = String(form.get('id') ?? '')
  const done = String(form.get('done') ?? '') === 'true'
  if (!ID_PATTERN.test(id)) {
    return data({ error: t('That event id makes no sense.') }, { status: 400 })
  }
  const response = await cms.fetch(`/api/events/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ done }),
  })
  if (isRefusal(response)) {
    const failure = await readFailure(response, REFUSAL_FALLBACK)
    return data({ error: failureText(failure, REFUSAL_FALLBACK) }, { status: FORBIDDEN })
  }
  if (!response.ok) {
    return data({ error: WRITE_FALLBACK }, { status: BAD_GATEWAY })
  }
  return data({ error: null }, { status: 200 })
}

export const ErrorBoundary = RouteErrorBoundary

function DoneToggle({ event }: { event: UpcomingEventView }) {
  return (
    <Form method="post" className="pt-0.5">
      <input type="hidden" name="id" value={event.id} />
      <input type="hidden" name="done" value={event.done ? 'false' : 'true'} />
      <button
        type="submit"
        aria-pressed={event.done}
        aria-label={t('Done — {title}', { title: event.title })}
        className={`relative grid size-5 place-items-center rounded-[4px] border text-xs after:absolute after:-inset-2.5 after:content-[''] leading-none transition-colors ${
          event.done
            ? 'border-accent bg-accent text-on-accent'
            : 'border-hairline text-transparent hover:border-accent'
        }`}
      >
        <span aria-hidden={true}>✓</span>
      </button>
    </Form>
  )
}

function UpcomingRow({ event }: { event: UpcomingEventView }) {
  return (
    <li className="flex items-start gap-3 border-b border-hairline py-3 last:border-b-0">
      <DoneToggle event={event} />
      <div className="min-w-0 flex-1">
        <p className={event.done ? 'text-sm text-ink-faint line-through' : 'text-sm'}>
          <Link to={eventHref(event.id)} className="underline-offset-2 hover:underline">
            {event.title}
          </Link>
        </p>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="tnum font-mono text-xs text-ink-faint">{event.date}</span>
          <TypeChip type={event.type} />
          {event.repeats === null ? null : (
            <span className="text-xs text-ink-faint">
              {said(EVENT_REPEAT_LABELS[event.repeats])}
            </span>
          )}
          {event.related === null ? null : (
            <Link
              to={event.related.to}
              className="text-xs text-accent underline underline-offset-2"
            >
              {event.related.label}
            </Link>
          )}
        </p>
        {event.notes === null ? null : (
          <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-ink-soft">{event.notes}</p>
        )}
      </div>
    </li>
  )
}

function EmptyCalendar({ addTo }: { addTo: string }) {
  return (
    <EmptyState
      title={t('No events yet')}
      action={<ButtonLink to={addTo}>{t('Add event')}</ButtonLink>}
    >
      {t(
        'A results day, a dividend date, a checkpoint you set yourself — whatever you add lands in this grid and in the list below.',
      )}
    </EmptyState>
  )
}

/** The month on screen decides the day the form opens on; today, when that is this month. */
function addHref(month: string, thisMonth: string): string {
  return month === thisMonth ? '/calendar/new' : `/calendar/new?date=${month}-01`
}

export default function Calendar({ actionData, loaderData }: Route.ComponentProps) {
  const { month, monthLabel, type } = loaderData
  const addTo = addHref(month, loaderData.thisMonth)
  const empty = loaderData.totalCount === 0
  const expected = loaderData.expected?.dividends ?? []
  const expectedHere = expected.some(({ day }) => day.startsWith(month))
  const error = actionData === undefined ? null : actionData.error
  return (
    <div className="space-y-6">
      <PageHeading
        kicker={t('Dates to watch')}
        title={t('Calendar')}
        aside={
          <>
            <MonthNav
              month={month}
              previousMonth={loaderData.previousMonth}
              nextMonth={loaderData.nextMonth}
              thisMonth={loaderData.thisMonth}
              type={type}
            />
            <ButtonLink to={addTo}>{t('Add event')}</ButtonLink>
          </>
        }
      />

      {loaderData.notice === null ? null : (
        <SavedNotice to={calendarHref(month, type)}>{loaderData.notice}</SavedNotice>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-medium tracking-tightest">{monthLabel}</h2>
        <TypeFilter month={month} type={type} />
      </div>

      {error === null ? null : <Notice tone="alert">{error}</Notice>}

      <MonthGrid
        days={loaderData.days}
        expected={expected}
        label={t('{monthLabel} calendar', { monthLabel })}
      />

      <div className="sm:hidden">
        <MonthList days={loaderData.days} expected={expected} />
      </div>

      {empty ? <EmptyCalendar addTo={addTo} /> : null}

      {!(empty || expectedHere) && loaderData.monthCount === 0 ? (
        <p className="text-sm text-ink-faint">{t('Nothing in this month.')}</p>
      ) : null}

      <section className="space-y-1 pt-2">
        <h2 className="font-display text-xl font-medium tracking-tightest">{t('Upcoming')}</h2>
        {loaderData.upcoming.length === 0 ? (
          <p className="pt-2 text-sm text-ink-faint">
            {t('Nothing scheduled from today onwards.')}
          </p>
        ) : (
          <ul>
            {loaderData.upcoming.map((event) => (
              <UpcomingRow key={event.id} event={event} />
            ))}
          </ul>
        )}
      </section>

      <p className="text-sm text-ink-soft">
        {rich('See these in your own calendar app: <a>make a calendar link</a>.', {
          a: (inner) => <AccentLink to={`/settings#${CALENDAR_LINK_ID}`}>{inner}</AccentLink>,
        })}
      </p>

      {loaderData.expected === null ? null : <ExpectedDividendsSection {...loaderData.expected} />}
    </div>
  )
}
