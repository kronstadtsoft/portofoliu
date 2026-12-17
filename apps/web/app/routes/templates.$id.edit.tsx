import { data, Form, redirect } from 'react-router'
import { EditedFrom, FailureNotice, SubmitRow } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { TemplateFields } from '../components/template-ui'
import { Button, PageHeading } from '../components/ui'
import { templateBody, templateDraft } from '../lib/checklist-templates'
import { getTemplate } from '../lib/checklist-templates.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { EDITED_FROM } from '../lib/ledger-fields'
import { draftAfter, saveEdited, writeDoc } from '../lib/ledger-write.server'
import { NO_FAILURE } from '../lib/payload-errors'
import { requireRowId } from '../lib/row.server'
import type { Route } from './+types/templates.$id.edit'

const BAD_REQUEST = 400

const DELETE_COPY =
  'Notes that carry a copy of this checklist keep every item, tick and note — they were ' +
  'copied when it was attached. Only the link back to this template goes. There is no undo.'

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData === undefined ? 'Template' : loaderData.name} — Portofoliu` }]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const id = requireRowId(params.id)
  const template = await getTemplate(cmsReader(env, request), id)
  return { id, name: template.name, draft: templateDraft(template) }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const form = await request.formData()
  const intent = form.get('intent')

  if (intent === 'delete') {
    const removed = await writeDoc(cms, `/api/checklist-templates/${id}`, 'DELETE')
    if (!removed.ok) {
      return data({ failure: removed.failure, draft: null }, { status: BAD_REQUEST })
    }
    throw redirect('/templates')
  }

  if (intent === 'duplicate') {
    const template = await getTemplate(cms, id)
    const copy = await writeDoc(cms, '/api/checklist-templates', 'POST', {
      name: `${template.name} (copy)`,
      description: template.description,
      items: [...template.items],
    })
    if (!copy.ok) {
      return data({ failure: copy.failure, draft: null }, { status: BAD_REQUEST })
    }
    throw redirect(copy.id === null ? '/templates' : `/templates/${copy.id}/edit`)
  }

  const saved = await saveEdited(cms, `/api/checklist-templates/${id}`, templateBody(form), form)
  if (!saved.ok) {
    return data({ failure: saved.failure, draft: draftAfter(form, saved) }, { status: BAD_REQUEST })
  }
  throw redirect('/templates')
}

export const ErrorBoundary = RouteErrorBoundary

function DeleteSection() {
  return (
    <details className="border-t border-hairline pt-5">
      <summary className="cursor-pointer text-sm text-ink-faint transition-colors hover:text-down">
        Delete this template
      </summary>
      <div className="mt-4 space-y-3">
        <p className="max-w-md text-sm leading-relaxed text-ink-soft">{DELETE_COPY}</p>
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

export default function EditTemplate({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? loaderData.draft
  return (
    <div className="max-w-2xl space-y-7">
      <PageHeading kicker="Checklist template" title={loaderData.name} />

      <Form method="post" className="space-y-7" key={loaderData.id}>
        <FailureNotice failure={failure} />
        <EditedFrom
          opened={loaderData.draft[EDITED_FROM] ?? ''}
          refused={actionData?.draft ?? null}
        />
        <TemplateFields draft={draft} errors={failure.fields} />
        <SubmitRow label="Save template" busyLabel="Saving…" cancelTo="/templates" />
      </Form>

      <Form method="post" className="border-t border-hairline pt-5">
        <input type="hidden" name="intent" value="duplicate" />
        <p className="mb-3 max-w-prose text-sm leading-relaxed text-ink-soft">
          A copy is the way to try a variation without disturbing the notes that answer this one.
        </p>
        <Button variant="quiet">Duplicate</Button>
      </Form>

      <DeleteSection />
    </div>
  )
}
