import { data, Form, redirect } from 'react-router'
import { ConfirmDelete, EditedFrom, FailureNotice, SubmitRow } from '../components/form'
import { ResearchFields } from '../components/research-form'
import { RouteErrorBoundary } from '../components/route-error'
import { AccentLink, PageHeading } from '../components/ui'
import { phrase, t } from '../i18n/text'
import { readBuyZone } from '../lib/buy-zone'
import { listTemplates } from '../lib/checklist-templates.server'
import { getSettings, listTags } from '../lib/cms-docs.server'
import { asRelationId, asText } from '../lib/cms-json'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { deleteDisclosure } from '../lib/ledger-delete'
import { dependentsOf } from '../lib/ledger-delete.server'
import { EDITED_FROM, readForm } from '../lib/ledger-fields'
import { draftAfter, saveEdited, writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import { refreshAfterSave } from '../lib/portfolio.server'
import {
  editableProse,
  proseSections,
  researchBody,
  researchDraft,
  storedValuation,
  tagIdsOf,
  templateIdOf,
} from '../lib/research-fields'
import { readTags } from '../lib/research-list'
import { resolveChecklist, resolveTags } from '../lib/research-write.server'
import { requireRow, requireRowId } from '../lib/row.server'
import type { Route } from './+types/research.$id.edit'

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: `${loaderData === undefined ? t('Research') : loaderData.company} — Portofoliu`,
    },
  ]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const doc = requireRow(await cms.readMaybe(`/api/research/${id}?depth=1`))
  const [tagDocs, settings, templates, dependents] = await Promise.all([
    listTags(cms),
    getSettings(cms),
    listTemplates(cms),
    dependentsOf(cms, 'research', id),
  ])
  return {
    id,
    company: asText(doc['company']) ?? t('Research {id}', { id }),
    draft: researchDraft(doc),
    tags: readTags(tagDocs),
    tagIds: readTags(doc['tags']).map((tag) => tag.id),
    sections: proseSections(doc),
    baseCurrency: settings.baseCurrency,
    templates: templates.map((template) => ({ id: template.id, name: template.name })),
    zoneStamp: readBuyZone(doc['buyZone'])?.stamp ?? null,
    deleteLines: deleteDisclosure(dependents),
  }
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData()
  return await keepingDraft(
    () => save(args, form),
    (failure) =>
      data({ failure, draft: draftOf(form), tagIds: [...tagIdsOf(form)] }, { status: 400 }),
  )
}

async function save({ request, params, context }: Route.ActionArgs, form: FormData) {
  const { env, ctx } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)

  if (form.get('intent') === 'delete') {
    const removed = await writeDoc(cms, `/api/research/${id}`, 'DELETE')
    if (!removed.ok) {
      return data({ failure: removed.failure, draft: null, tagIds: null }, { status: 400 })
    }
    throw redirect('/research?saved=deleted')
  }

  const stored = requireRow(await cms.readMaybe(`/api/research/${id}?depth=0`))
  const tags = await resolveTags(cms, form, readTags(await listTags(cms)))
  if (tags.failure !== null) {
    return data(
      { failure: tags.failure, draft: draftOf(form), tagIds: [...tags.ids] },
      { status: 400 },
    )
  }

  const checklist = await resolveChecklist(cms, form, templateIdOf(stored))
  const read = readForm(() =>
    researchBody(form, {
      tags: tags.ids,
      prose: editableProse(stored),
      note: stored,
      stored: storedValuation(stored),
      now: new Date(),
      checklistTemplate: checklist.template,
      checklistItems: checklist.items,
    }),
  )
  const saved = read.ok ? await saveEdited(cms, `/api/research/${id}`, read.value, form) : read
  if (!saved.ok) {
    return data(
      { failure: saved.failure, draft: draftAfter(form, saved), tagIds: [...tags.ids] },
      { status: 400 },
    )
  }
  const previousSymbol = asText(stored['quoteSymbol'])
  const nextSymbol =
    read.ok && typeof read.value['quoteSymbol'] === 'string' ? read.value['quoteSymbol'] : null
  if (nextSymbol !== null && nextSymbol !== previousSymbol) {
    ctx.waitUntil(refreshAfterSave(env, asRelationId(stored['owner']) ?? saved.owner ?? request))
  }
  throw redirect(`/research/${id}?saved=updated`)
}

export const ErrorBoundary = RouteErrorBoundary

const DELETE_ADVICE = phrase(
  'Delete a note written by mistake or twice. To stop following a company, set the status to Passed instead: the note and its reasoning stay.',
)

export default function EditResearch({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? loaderData.draft
  const checked = new Set(actionData?.tagIds ?? loaderData.tagIds)
  return (
    <div className="max-w-2xl space-y-7">
      <PageHeading
        kicker={t('Research note')}
        title={loaderData.company}
        aside={<AccentLink to="/policy">{t('Methodology')}</AccentLink>}
      />

      <Form method="post" className="space-y-7" key={loaderData.id}>
        <FailureNotice failure={failure} />
        <EditedFrom
          opened={loaderData.draft[EDITED_FROM] ?? ''}
          refused={actionData?.draft ?? null}
        />
        <ResearchFields
          draft={draft}
          errors={failure.fields}
          tags={loaderData.tags}
          checked={checked}
          sections={loaderData.sections}
          baseCurrency={loaderData.baseCurrency}
          templates={loaderData.templates}
          zoneStamp={loaderData.zoneStamp}
        />
        <SubmitRow
          label={t('Save note')}
          busyLabel={t('Saving…')}
          cancelTo={`/research/${loaderData.id}`}
        />
      </Form>

      <ConfirmDelete
        summary={t('Delete this note')}
        advice={DELETE_ADVICE}
        lines={loaderData.deleteLines}
      />
    </div>
  )
}
