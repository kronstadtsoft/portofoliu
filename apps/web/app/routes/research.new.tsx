import { data, Form, redirect } from 'react-router'
import { FailureNotice, SubmitRow } from '../components/form'
import { ResearchFields } from '../components/research-form'
import { RouteErrorBoundary } from '../components/route-error'
import { PageHeading } from '../components/ui'
import { t } from '../i18n/text'
import { listTemplates } from '../lib/checklist-templates.server'
import { getSettings, listTags } from '../lib/cms-docs.server'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { readForm } from '../lib/ledger-fields'
import { writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import { refreshAfterSave } from '../lib/portfolio.server'
import {
  NO_VALUATION,
  PROSE_KEYS,
  proseSections,
  researchBody,
  tagIdsOf,
} from '../lib/research-fields'
import { readTags } from '../lib/research-list'
import { resolveChecklist, resolveTags } from '../lib/research-write.server'
import type { Route } from './+types/research.new'

export function meta() {
  return [{ title: t('Write a note — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const [tagDocs, settings, templates] = await Promise.all([
    listTags(cms),
    getSettings(cms),
    listTemplates(cms),
  ])
  return {
    tags: readTags(tagDocs),
    baseCurrency: settings.baseCurrency,
    sections: proseSections(null),
    templates: templates.map((template) => ({ id: template.id, name: template.name })),
  }
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData()
  return await keepingDraft(
    () => create(args, form),
    (failure) =>
      data({ failure, draft: draftOf(form), tagIds: [...tagIdsOf(form)] }, { status: 400 }),
  )
}

async function create({ request, context }: Route.ActionArgs, form: FormData) {
  const { env, ctx } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const tags = await resolveTags(cms, form, readTags(await listTags(cms)))
  if (tags.failure !== null) {
    return data(
      { failure: tags.failure, draft: draftOf(form), tagIds: [...tags.ids] },
      { status: 400 },
    )
  }

  const checklist = await resolveChecklist(cms, form, null)
  const read = readForm(() =>
    researchBody(form, {
      tags: tags.ids,
      prose: PROSE_KEYS,
      note: null,
      stored: NO_VALUATION,
      now: new Date(),
      checklistTemplate: checklist.template,
      checklistItems: checklist.items,
    }),
  )
  const result = read.ok ? await writeDoc(cms, '/api/research', 'POST', read.value) : read
  if (!result.ok) {
    return data(
      { failure: result.failure, draft: draftOf(form), tagIds: [...tags.ids] },
      { status: 400 },
    )
  }
  if (
    read.ok &&
    typeof read.value['quoteSymbol'] === 'string' &&
    read.value['quoteSymbol'] !== ''
  ) {
    ctx.waitUntil(refreshAfterSave(env, result.owner ?? request))
  }
  throw redirect(result.id === null ? '/research' : `/research/${result.id}?saved=added`)
}

export const ErrorBoundary = RouteErrorBoundary

export default function NewResearch({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? {}
  const checked = new Set(actionData?.tagIds ?? [])
  return (
    <div className="max-w-2xl space-y-7">
      <PageHeading kicker={t('New note')} title={t('Write a note')} />

      <p className="max-w-prose text-sm leading-relaxed text-ink-soft">
        {t(
          'Everything below the company name is optional. A note is worth writing before it is finished — the checklist and the value per share can wait for the reading.',
        )}
      </p>

      <Form method="post" className="space-y-7">
        <FailureNotice failure={failure} />
        <ResearchFields
          draft={draft}
          errors={failure.fields}
          tags={loaderData.tags}
          checked={checked}
          sections={loaderData.sections}
          baseCurrency={loaderData.baseCurrency}
          templates={loaderData.templates}
          zoneStamp={null}
        />
        <SubmitRow label={t('Save note')} busyLabel={t('Saving…')} cancelTo="/research" />
      </Form>
    </div>
  )
}
