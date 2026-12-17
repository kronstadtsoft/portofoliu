import { data, Form, redirect } from 'react-router'
import { EventFields } from '../components/event-form'
import { CheckboxField, EditedFrom, FailureNotice, SubmitRow } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { Button, PageHeading } from '../components/ui'
import { eventSubjects } from '../lib/cms-docs.server'
import { asFlag, asRecord, asText } from '../lib/cms-json'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { eventDraft, eventInput, eventMonthHref, monthOf } from '../lib/event-fields'
import { dateInputValue, EDITED_FROM } from '../lib/ledger-fields'
import { draftAfter, saveEdited, writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import { requireRow, requireRowId } from '../lib/row.server'
import type { Route } from './+types/calendar.$id.edit'

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData === undefined ? 'Event' : loaderData.title} — Portofoliu` }]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const doc = requireRow(await cms.readMaybe(`/api/events/${id}?depth=0`))
  const day = dateInputValue(asText(doc['date']))
  return {
    id,
    title: asText(doc['title']) ?? `Event ${id}`,
    draft: eventDraft(doc),
    done: asFlag(doc['done']),
    month: monthOf(day),
    subjects: await eventSubjects(cms),
  }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const form = await request.formData()

  if (form.get('intent') === 'delete') {
    const stored = asRecord(await cms.readMaybe(`/api/events/${id}?depth=0`))
    const removed = await writeDoc(cms, `/api/events/${id}`, 'DELETE')
    if (!removed.ok) {
      return data({ failure: removed.failure, draft: null }, { status: 400 })
    }
    throw redirect(eventMonthHref(dateInputValue(asText(stored?.['date'])), 'deleted', null))
  }

  const input = eventInput(form)
  if (Object.keys(input.fields).length > 0) {
    return data(
      { failure: { message: null, fields: input.fields }, draft: draftOf(form) },
      { status: 400 },
    )
  }

  const saved = await saveEdited(cms, `/api/events/${id}`, input.body, form)
  if (!saved.ok) {
    return data({ failure: saved.failure, draft: draftAfter(form, saved) }, { status: 400 })
  }
  throw redirect(eventMonthHref(input.day, 'updated', Number(id)))
}

export const ErrorBoundary = RouteErrorBoundary

function DeleteSection() {
  return (
    <details className="border-t border-hairline pt-5">
      <summary className="cursor-pointer text-sm text-ink-faint transition-colors hover:text-down">
        Delete this event
      </summary>
      <div className="mt-4 space-y-3">
        <p className="max-w-md text-sm leading-relaxed text-ink-soft">
          The marker goes for good. Whatever it pointed at — a holding, a note — stays where it is.
        </p>
        <Form method="post">
          <input type="hidden" name="intent" value="delete" />
          <Button variant="quiet" className="text-down hover:border-down">
            Yes, delete it
          </Button>
        </Form>
      </div>
    </details>
  )
}

export default function EditEvent({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const posted = actionData?.draft ?? null
  const draft = posted ?? loaderData.draft
  const done = posted === null ? loaderData.done : posted['done'] === 'true'
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading kicker="Event" title={loaderData.title} />

      <Form method="post" className="space-y-5" key={loaderData.id}>
        <FailureNotice failure={failure} />
        <EditedFrom
          opened={loaderData.draft[EDITED_FROM] ?? ''}
          refused={actionData?.draft ?? null}
        />
        <EventFields draft={draft} errors={failure.fields} subjects={loaderData.subjects} />
        <CheckboxField
          label="Done"
          name="done"
          defaultChecked={done}
          hint="A done event stays on the calendar, struck through."
        />
        <SubmitRow
          label="Save event"
          busyLabel="Saving…"
          cancelTo={`/calendar?month=${loaderData.month}`}
        />
      </Form>

      <DeleteSection />
    </div>
  )
}
