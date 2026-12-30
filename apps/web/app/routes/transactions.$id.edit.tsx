import { data, Form, redirect } from 'react-router'
import { ConfirmDelete, EditedFrom, FailureNotice, SubmitRow } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { TransactionFields } from '../components/transaction-form'
import { AccentLink, PageHeading } from '../components/ui'
import { rich, t } from '../i18n/text'
import { asRecord, asRelationId, asText } from '../lib/cms-json'
import { type CmsReader, cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { EDITED_FROM } from '../lib/ledger-fields'
import { draftAfter, saveEdited, writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import { requireRow, requireRowId } from '../lib/row.server'
import { correctionIn, onForm, transactionDraft } from '../lib/transactions'
import type { Route } from './+types/transactions.$id.edit'

export function meta() {
  return [{ title: t('Transaction — Portofoliu') }]
}

const readEntry = async (cms: CmsReader, id: string) =>
  requireRow(await cms.readMaybe(`/api/transactions/${id}?depth=0`))

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const doc = await readEntry(cms, id)
  const holding = asRelationId(doc['holding'])
  const held = asRecord(await cms.readMaybe(`/api/holdings/${holding}?depth=0`))
  return {
    id,
    holding,
    name: asText(held?.['name']) ?? t('Holding {holding}', { holding }),
    draft: transactionDraft(doc),
  }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const form = await request.formData()
  return await keepingDraft(
    async () => {
      const list = `/holdings/${asRelationId((await readEntry(cms, id))['holding'])}/transactions`
      if (form.get('intent') === 'delete') {
        const removed = await writeDoc(cms, `/api/transactions/${id}`, 'DELETE')
        if (!removed.ok) {
          return data({ failure: removed.failure, draft: null }, { status: 400 })
        }
        throw redirect(`${list}?saved=deleted`)
      }
      const read = correctionIn(form)
      const saved = read.ok
        ? await saveEdited(cms, `/api/transactions/${id}`, read.value, form)
        : read
      if (!saved.ok) {
        return data(
          { failure: onForm(saved.failure), draft: draftAfter(form, saved) },
          { status: 400 },
        )
      }
      throw redirect(`${list}?saved=updated&id=${id}`)
    },
    (failure) => data({ failure, draft: draftOf(form) }, { status: 400 }),
  )
}

export const ErrorBoundary = RouteErrorBoundary

export default function EditTransaction({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const { holding, draft: stored } = loaderData
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading kicker={t('Transaction')} title={loaderData.name} />
      <p className="text-sm leading-relaxed text-ink-soft">
        {rich(
          'Correcting a transaction does not change the quantity or cost of the holding. If those are wrong too, <a>edit the holding</a>.',
          { a: (inner) => <AccentLink to={`/holdings/${holding}/edit`}>{inner}</AccentLink> },
        )}
      </p>
      <Form method="post" className="space-y-5" key={loaderData.id}>
        <FailureNotice failure={failure} />
        <EditedFrom opened={stored[EDITED_FROM] ?? ''} refused={actionData?.draft ?? null} />
        <TransactionFields
          draft={actionData?.draft ?? stored}
          errors={failure.fields}
          baseCurrency={stored['paid.currency'] ?? ''}
        />
        <SubmitRow
          label={t('Save transaction')}
          busyLabel={t('Saving…')}
          cancelTo={`/holdings/${holding}/transactions`}
        />
      </Form>
      <ConfirmDelete
        summary={t('Delete this transaction')}
        lines={[
          t('The entry goes for good. The quantity and cost of the holding stay as they are.'),
        ]}
      />
    </div>
  )
}
