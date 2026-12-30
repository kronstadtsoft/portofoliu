import { data, Form, redirect } from 'react-router'
import { EventFields } from '../components/event-form'
import { FailureNotice, SubmitRow } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { Notice, PageHeading } from '../components/ui'
import { t } from '../i18n/text'
import { eventSubjects } from '../lib/cms-docs.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { eventInput, eventMonthHref, monthOf, type SubjectGroups } from '../lib/event-fields'
import { type Draft, dayToIso, todayIso } from '../lib/ledger-fields'
import { writeDoc } from '../lib/ledger-write.server'
import { memberTimeZone } from '../lib/member-settings.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import type { Route } from './+types/calendar.new'

export function meta() {
  return [{ title: t('Add event — Portofoliu') }]
}

function dayOf(url: URL, today: string): string {
  const asked = url.searchParams.get('date') ?? ''
  return dayToIso(asked) === null ? today : asked
}

/** An expected dividend opens the form filled in, with a day that is still only an estimate. */
function dividendDraft(url: URL, { holdings }: SubjectGroups): Draft | null {
  const subject = `holding:${url.searchParams.get('dividend')}`
  const holding = holdings.find(({ value }) => value === subject)
  return holding === undefined
    ? null
    : { subject, type: 'ex-dividend', title: t('{name} ex-dividend', { name: holding.label }) }
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const [subjects, timeZone] = await Promise.all([eventSubjects(cms), memberTimeZone(context)])
  const url = new URL(request.url)
  const day = dayOf(url, todayIso(timeZone))
  const dividend = dividendDraft(url, subjects)
  return {
    draft: { date: day, ...dividend },
    estimated: dividend !== null,
    subjects,
    month: monthOf(day),
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const input = eventInput(form)

  if (Object.keys(input.fields).length > 0) {
    return data(
      { failure: { message: null, fields: input.fields }, draft: draftOf(form) },
      { status: 400 },
    )
  }

  const saved = await writeDoc(cms, '/api/events', 'POST', input.body)
  if (!saved.ok) {
    return data({ failure: saved.failure, draft: draftOf(form) }, { status: 400 })
  }
  throw redirect(eventMonthHref(input.day, 'added', saved.id))
}

export const ErrorBoundary = RouteErrorBoundary

export default function NewEvent({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? loaderData.draft
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading kicker={t('New')} title={t('Add event')} />

      <p className="text-sm leading-relaxed text-ink-soft">
        {t(
          'A dated marker on the calendar — a results day, a dividend date, a checkpoint you set yourself.',
        )}
      </p>

      {loaderData.estimated ? (
        <Notice>
          {t(
            'The day below is an estimate from last year. Change it to the one the company announced.',
          )}
        </Notice>
      ) : null}

      <Form method="post" className="space-y-5">
        <FailureNotice failure={failure} />
        <EventFields draft={draft} errors={failure.fields} subjects={loaderData.subjects} />
        <SubmitRow
          label={t('Add event')}
          busyLabel={t('Adding…')}
          cancelTo={`/calendar?month=${loaderData.month}`}
        />
      </Form>
    </div>
  )
}
