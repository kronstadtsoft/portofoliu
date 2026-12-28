import { data, Form, Link, redirect } from 'react-router'
import { RouteErrorBoundary } from '../components/route-error'
import { Button, ButtonLink, Card, KICKER, Notice, PageHeading } from '../components/ui'
import { phrase, rich, said, t } from '../i18n/text'
import { addStarterTemplates, listTemplates } from '../lib/checklist-templates.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import type { Route } from './+types/templates'

const BAD_REQUEST = 400

export function meta() {
  return [{ title: t('Checklist templates — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  return { templates: await listTemplates(cmsReader(env, request)) }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const refused = await addStarterTemplates(cmsReader(env, request))
  if (refused !== null) {
    return data({ error: refused.message }, { status: BAD_REQUEST })
  }
  throw redirect('/templates')
}

export const ErrorBoundary = RouteErrorBoundary

const LEDE = phrase(
  'A checklist template is the set of tests you ask of every business. A note copies one when it is attached, so what you change here never rewrites a note already written.',
)

function Starters({ error }: { error: string | null }) {
  return (
    <div className="space-y-6">
      <PageHeading kicker={t('Checklists')} title={t('Templates')} />
      {error === null ? null : <Notice tone="warn">{error}</Notice>}
      <Card className="max-w-2xl px-6 py-7">
        <p className={KICKER}>{t('Nothing defined yet')}</p>
        <div className="mt-3 max-w-prose space-y-3 text-sm leading-relaxed text-ink-soft">
          <p>{said(LEDE)}</p>
          <p>
            {rich(
              'Two are worth having from the start: <b>Quality compounder</b>, the eight things a business has to demonstrate, and <b2>Downside-first</b2>, the same reading from the other end. Both are yours to edit once they exist.',
              { b: (inner) => <strong>{inner}</strong>, b2: (inner) => <strong>{inner}</strong> },
            )}
          </p>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <Form method="post">
            <Button>{t('Add the starter templates')}</Button>
          </Form>
          <ButtonLink to="/templates/new">{t('Write your own')}</ButtonLink>
        </div>
      </Card>
    </div>
  )
}

export default function Templates({ loaderData, actionData }: Route.ComponentProps) {
  const { templates } = loaderData
  if (templates.length === 0) {
    return <Starters error={actionData?.error ?? null} />
  }
  return (
    <div className="space-y-6">
      <PageHeading
        kicker={t('Checklists')}
        title={t('Templates')}
        aside={<ButtonLink to="/templates/new">{t('New template')}</ButtonLink>}
      />
      <p className="max-w-prose text-sm leading-relaxed text-ink-soft">{said(LEDE)}</p>
      <Card className="px-4 sm:px-5">
        <ul className="divide-y divide-hairline">
          {templates.map((template) => (
            <li key={template.id} className="py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <Link
                  to={`/templates/${template.id}/edit`}
                  className="text-sm font-medium underline-offset-2 hover:underline"
                >
                  {template.name}
                </Link>
                <span className="tnum font-mono text-xs text-ink-faint">
                  {template.items.length} {template.items.length === 1 ? t('item') : t('items')}
                </span>
              </div>
              {template.description === null ? null : (
                <p className="mt-1.5 max-w-prose text-xs leading-relaxed text-ink-soft">
                  {template.description}
                </p>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
