import { data, Form, redirect } from 'react-router'
import { SubmitRow } from '../components/form'
import { ResearchFields } from '../components/research-form'
import { RouteErrorBoundary } from '../components/route-error'
import { AccentLink, FormNotice, PageHeading } from '../components/ui'
import { readBuyZone } from '../lib/buy-zone'
import { listTemplates } from '../lib/checklist-templates.server'
import { getSettings, listTags } from '../lib/cms-docs.server'
import { asText } from '../lib/cms-json'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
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
  return [{ title: `${loaderData === undefined ? 'Research' : loaderData.company} — Portofoliu` }]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const doc = requireRow(await cms.readMaybe(`/api/research/${id}?depth=1`))
  const [tagDocs, settings, templates] = await Promise.all([
    listTags(cms),
    getSettings(cms),
    listTemplates(cms),
  ])
  return {
    id,
    company: asText(doc['company']) ?? `Research ${id}`,
    draft: researchDraft(doc),
    tags: readTags(tagDocs),
    tagIds: readTags(doc['tags']).map((tag) => tag.id),
    sections: proseSections(doc),
    baseCurrency: settings.baseCurrency,
    templates: templates.map((template) => ({ id: template.id, name: template.name })),
    zoneStamp: readBuyZone(doc['buyZone'])?.stamp ?? null,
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
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)

  const stored = requireRow(await cms.readMaybe(`/api/research/${id}?depth=0`))
  const tags = await resolveTags(cms, form, readTags(await listTags(cms)))
  if (tags.failure !== null) {
    return data(
      { failure: tags.failure, draft: draftOf(form), tagIds: [...tags.ids] },
      { status: 400 },
    )
  }

  const checklist = await resolveChecklist(cms, form, templateIdOf(stored))
  const body = researchBody(form, {
    tags: tags.ids,
    prose: editableProse(stored),
    stored: storedValuation(stored),
    now: new Date(),
    checklistTemplate: checklist.template,
    checklistItems: checklist.items,
  })
  const saved = await writeDoc(cms, `/api/research/${id}`, 'PATCH', body)
  if (!saved.ok) {
    return data(
      { failure: saved.failure, draft: draftOf(form), tagIds: [...tags.ids] },
      { status: 400 },
    )
  }
  throw redirect(`/research/${id}?saved=updated`)
}

export const ErrorBoundary = RouteErrorBoundary

export default function EditResearch({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? loaderData.draft
  const checked = new Set(actionData?.tagIds ?? loaderData.tagIds)
  return (
    <div className="max-w-2xl space-y-7">
      <PageHeading
        kicker="Research note"
        title={loaderData.company}
        aside={<AccentLink to="/policy">Methodology</AccentLink>}
      />

      <Form method="post" className="space-y-7">
        <FormNotice message={failure.message} />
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
        <SubmitRow label="Save note" busyLabel="Saving…" cancelTo={`/research/${loaderData.id}`} />
      </Form>
    </div>
  )
}
