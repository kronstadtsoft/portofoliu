import { data, Form, redirect } from 'react-router'
import { AccountFields } from '../components/account-form'
import {
  CheckboxField,
  ConfirmDelete,
  EditedFrom,
  FailureNotice,
  SubmitRow,
} from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { PageHeading } from '../components/ui'
import { t } from '../i18n/text'
import { asFlag, asNumber, asRecord, asText, query } from '../lib/cms-json'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { accountBody, type Draft, EDITED_FROM, editedFromOf } from '../lib/ledger-fields'
import { draftAfter, saveEdited, writeDoc } from '../lib/ledger-write.server'
import { NO_FAILURE } from '../lib/payload-errors'
import { requireRow, requireRowId } from '../lib/row.server'
import type { Route } from './+types/accounts.$id.edit'

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: `${loaderData === undefined ? t('Account') : loaderData.name} — Portofoliu`,
    },
  ]
}

function toDraft(doc: Record<string, unknown>): Draft {
  return {
    name: asText(doc['name']) ?? '',
    type: asText(doc['type']) ?? 'broker',
    currency: asText(doc['currency']) ?? 'EUR',
    institution: asText(doc['institution']) ?? '',
    notes: asText(doc['notes']) ?? '',
    ...editedFromOf(doc),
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
    name: asText(doc['name']) ?? t('Account {id}', { id }),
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
    return t('Nothing sits here, so it can go for good. There is no undo.')
  }
  if (holdings === 1) {
    return t(
      'One holding sits here. Deleting the account releases it to “held directly”. The holding and its history stay. There is no undo.',
    )
  }
  return t(
    '{holdings} holdings sit here. Deleting the account releases them to “held directly”. The holdings and their history stay. There is no undo.',
    { holdings },
  )
}

export default function EditAccount({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? loaderData.draft
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading kicker={t('Account')} title={loaderData.name} />

      <Form method="post" className="space-y-5" key={loaderData.id}>
        <FailureNotice failure={failure} />
        <EditedFrom
          opened={loaderData.draft[EDITED_FROM] ?? ''}
          refused={actionData?.draft ?? null}
        />
        <AccountFields draft={draft} errors={failure.fields} />
        <CheckboxField
          label={t('Archive this account')}
          name="archived"
          defaultChecked={loaderData.archived}
          hint={t(
            'Archiving closes every open holding in this account, so they leave the current total and stay listed as closed holdings. Unarchiving does not reopen them — reopen each one yourself. Deleting the account instead keeps its holdings open and releases them to “held directly”.',
          )}
        />
        <SubmitRow label={t('Save account')} busyLabel={t('Saving…')} cancelTo="/accounts" />
      </Form>

      <ConfirmDelete summary={t('Delete this account')} lines={[deleteCopy(loaderData.holdings)]} />
    </div>
  )
}
