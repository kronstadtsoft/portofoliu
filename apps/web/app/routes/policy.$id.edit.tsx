import {
  isSameText,
  lexicalFromText,
  POLICY_STATUS_LABELS,
  POLICY_STATUSES,
} from '@portfolio/shared'
import { data, Form, redirect } from 'react-router'
import {
  EditedFrom,
  FailureNotice,
  SelectField,
  SubmitRow,
  TextareaField,
  TextField,
} from '../components/form'
import { RichText } from '../components/richtext'
import { RouteErrorBoundary } from '../components/route-error'
import { Button, KICKER, PageHeading } from '../components/ui'
import { phrase, said, t } from '../i18n/text'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { textOf } from '../lib/ledger-fields'
import { draftAfter, saveEdited, writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import { readPolicy } from '../lib/policy.server'
import { asPolicyStatus, editableBody } from '../lib/policy-fields'
import { requireRowId } from '../lib/row.server'
import { optionsFrom } from '../lib/select-options'
import type { Route } from './+types/policy.$id.edit'

const BAD_REQUEST = 400

const STATUS_OPTIONS = optionsFrom(POLICY_STATUSES, POLICY_STATUS_LABELS)

const BODY_HINT = phrase(
  'A blank line starts a new paragraph. A line on its own, with a blank line before and after it, is a heading if it begins with "## ", and a smaller one with "### ".',
)

const FORMATTED_NOTE = phrase(
  "This document carries formatting the in-app editor can't hold yet, so the text stays as written and only the title and the status are editable here.",
)

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: `${loaderData === undefined ? t('Methodology') : loaderData.title} — Portofoliu`,
    },
  ]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const id = requireRowId(params.id)
  const policy = await readPolicy(cmsReader(env, request), id)
  return {
    id,
    title: policy.title,
    status: policy.status,
    body: policy.body,
    updatedAt: policy.updatedAt ?? '',
    ...editableBody(policy.body),
  }
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData()
  return await keepingDraft(
    () => save(args, form),
    (failure) => data({ failure, draft: draftOf(form) }, { status: BAD_REQUEST }),
  )
}

async function save({ request, params, context }: Route.ActionArgs, form: FormData) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  if (form.get('intent') === 'delete') {
    const removed = await writeDoc(cms, `/api/policies/${id}`, 'DELETE')
    if (!removed.ok) {
      return data({ failure: removed.failure, draft: null }, { status: BAD_REQUEST })
    }
    throw redirect('/policy')
  }
  const stored = await readPolicy(cms, id)
  const body: Record<string, unknown> = {
    title: textOf(form, 'title'),
    status: asPolicyStatus(textOf(form, 'status')),
  }
  const text = String(form.get('body') ?? '')
  if (editableBody(stored.body).editable && !isSameText(stored.body, text)) {
    body['body'] = lexicalFromText(text)
  }
  const saved = await saveEdited(cms, `/api/policies/${id}`, body, form)
  if (!saved.ok) {
    return data({ failure: saved.failure, draft: draftAfter(form, saved) }, { status: BAD_REQUEST })
  }
  throw redirect('/policy')
}

export const ErrorBoundary = RouteErrorBoundary

function DeleteSection() {
  return (
    <details className="border-t border-hairline pt-5">
      <summary className="cursor-pointer text-sm text-ink-faint transition-colors hover:text-down">
        {t('Delete this document')}
      </summary>
      <div className="mt-4 space-y-3">
        <p className="max-w-md text-sm leading-relaxed text-ink-soft">
          {t(
            'The document goes for good, and every earlier version behind it goes with it. There is no undo.',
          )}
        </p>
        <Form method="post">
          <input type="hidden" name="intent" value="delete" />
          <Button variant="quiet" className="text-down hover:border-down">
            {t('Yes, delete it')}
          </Button>
        </Form>
      </div>
    </details>
  )
}

export default function EditPolicy({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? {}
  return (
    <div className="max-w-2xl space-y-7">
      <PageHeading kicker={t('Methodology')} title={loaderData.title} />
      <Form method="post" className="space-y-6" key={loaderData.id}>
        <FailureNotice failure={failure} />
        <EditedFrom opened={loaderData.updatedAt} refused={actionData?.draft ?? null} />
        <TextField
          label={t('Title')}
          name="title"
          required={true}
          defaultValue={draft['title'] ?? loaderData.title}
          error={failure.fields['title']}
        />
        {loaderData.editable ? (
          <TextareaField
            label={t('Document')}
            name="body"
            rows={22}
            signs={true}
            defaultValue={draft['body'] ?? loaderData.text}
            hint={said(BODY_HINT)}
            error={failure.fields['body']}
          />
        ) : (
          <div className="space-y-2">
            <p className={KICKER}>{t('Document')}</p>
            <div className="rounded-md border border-hairline bg-surface px-5 py-4">
              <RichText value={loaderData.body} className="max-w-prose" />
            </div>
            <p className="max-w-prose text-xs leading-relaxed text-ink-faint">
              {said(FORMATTED_NOTE)}
            </p>
          </div>
        )}
        <SelectField
          label={t('Status')}
          name="status"
          options={STATUS_OPTIONS}
          defaultValue={draft['status'] ?? loaderData.status}
          hint={t('Saving this one as current archives whichever document was current before.')}
          error={failure.fields['status']}
        />
        <SubmitRow label={t('Save document')} busyLabel={t('Saving…')} cancelTo="/policy" />
      </Form>
      <DeleteSection />
    </div>
  )
}
