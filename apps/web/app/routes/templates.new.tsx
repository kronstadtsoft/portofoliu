import { data, Form, redirect } from 'react-router'
import { FailureNotice, SubmitRow } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { TemplateFields } from '../components/template-ui'
import { PageHeading } from '../components/ui'
import { t } from '../i18n/text'
import { templateBody } from '../lib/checklist-templates'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import type { Route } from './+types/templates.new'

const BAD_REQUEST = 400

export function meta() {
  return [{ title: t('New checklist template — Portofoliu') }]
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const written = await writeDoc(cms, '/api/checklist-templates', 'POST', templateBody(form))
  if (!written.ok) {
    return data({ failure: written.failure, draft: draftOf(form) }, { status: BAD_REQUEST })
  }
  throw redirect('/templates')
}

export const ErrorBoundary = RouteErrorBoundary

export default function NewTemplate({ actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  return (
    <div className="max-w-2xl space-y-7">
      <PageHeading kicker={t('Checklists')} title={t('New template')} />
      <Form method="post" className="space-y-7">
        <FailureNotice failure={failure} />
        <TemplateFields draft={actionData?.draft ?? {}} errors={failure.fields} />
        <SubmitRow label={t('Save template')} busyLabel={t('Saving…')} cancelTo="/templates" />
      </Form>
    </div>
  )
}
