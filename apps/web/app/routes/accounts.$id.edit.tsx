import { data, Form, redirect } from 'react-router'
import { AccountFields } from '../components/account-form'
import { CheckboxField, EditedFrom, FailureNotice, SubmitRow } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { Button, PageHeading } from '../components/ui'
import { asFlag, asNumber, asRecord, asText, query } from '../lib/cms-json'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { accountBody, type Draft, EDITED_FROM } from '../lib/ledger-fields'
import { draftAfter, saveEdited, writeDoc } from '../lib/ledger-write.server'
import { NO_FAILURE } from '../lib/payload-errors'
import { requireRow, requireRowId } from '../lib/row.server'
import type { Route } from './+types/accounts.$id.edit'

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData === undefined ? 'Account' : loaderData.name} — Portofoliu` }]
}

function toDraft(doc: Record<string, unknown>): Draft {
  return {
    name: asText(doc['name']) ?? '',
    type: asText(doc['type']) ?? 'broker',
    currency: asText(doc['currency']) ?? 'EUR',
    institution: asText(doc['institution']) ?? '',
    notes: asText(doc['notes']) ?? '',
    [EDITED_FROM]: asText(doc['updatedAt']) ?? '',
  }
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const doc = requireRow(await cms.readMaybe(`/api/accounts/${id}?depth=0`))
  const counted = asRecord(
    await cms.read(
      `/api/holdings?${query({ depth: '0', limit: '1', 'where[account][equals]': id })}`,
    ),
  )
  return {
    id,
    name: asText(doc['name']) ?? `Account ${id}`,
    draft: toDraft(doc),
    archived: asFlag(doc['archived']),
    holdings: asNumber(counted?.['totalDocs']) ?? 0,
  }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const form = await request.formData()

  if (form.get('intent') === 'delete') {
    const removed = await writeDoc(cms, `/api/accounts/${id}`, 'DELETE')
    if (!removed.ok) {
      return data({ failure: removed.failure, draft: null }, { status: 400 })
    }
    throw redirect('/accounts?saved=deleted')
  }

  const saved = await saveEdited(cms, `/api/accounts/${id}`, accountBody(form, true), form)
  if (!saved.ok) {
    return data({ failure: saved.failure, draft: draftAfter(form, saved) }, { status: 400 })
  }
  throw redirect(`/accounts?saved=updated&id=${id}`)
}

export const ErrorBoundary = RouteErrorBoundary

function deleteCopy(holdings: number): string {
  if (holdings === 0) {
    return 'Nothing sits here, so it can go for good. There is no undo.'
  }
  if (holdings === 1) {
    return 'One holding sits here. Deleting the account releases it to “held directly”. The holding and its history stay. There is no undo.'
  }
  return `${holdings} holdings sit here. Deleting the account releases them to “held directly”. The holdings and their history stay. There is no undo.`
}

function DeleteSection({ id, holdings }: { id: string; holdings: number }) {
  return (
    <details className="border-t border-hairline pt-5">
      <summary className="cursor-pointer text-sm text-ink-faint transition-colors hover:text-down">
        Delete this account
      </summary>
      <div className="mt-4 space-y-3">
        <p className="max-w-md text-sm leading-relaxed text-ink-soft">{deleteCopy(holdings)}</p>
        <Form method="post">
          <input type="hidden" name="intent" value="delete" />
          <input type="hidden" name="id" value={id} />
          <Button variant="quiet" className="text-down hover:border-down">
            Yes, delete it
          </Button>
        </Form>
      </div>
    </details>
  )
}

export default function EditAccount({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? loaderData.draft
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading kicker="Account" title={loaderData.name} />

      <Form method="post" className="space-y-5" key={loaderData.id}>
        <FailureNotice failure={failure} />
        <EditedFrom
          opened={loaderData.draft[EDITED_FROM] ?? ''}
          refused={actionData?.draft ?? null}
        />
        <AccountFields draft={draft} errors={failure.fields} />
        <CheckboxField
          label="Archive this account"
          name="archived"
          defaultChecked={loaderData.archived}
          hint="Archiving closes every open holding in this account, so they leave the current total and stay listed as closed holdings. Unarchiving does not reopen them — reopen each one yourself. Deleting the account instead keeps its holdings open and releases them to “held directly”."
        />
        <SubmitRow label="Save account" busyLabel="Saving…" cancelTo="/accounts" />
      </Form>

      <DeleteSection id={loaderData.id} holdings={loaderData.holdings} />
    </div>
  )
}
