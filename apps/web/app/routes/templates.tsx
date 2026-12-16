import { data, Form, Link, redirect } from 'react-router'
import { RouteErrorBoundary } from '../components/route-error'
import { Button, ButtonLink, Card, KICKER, Notice, PageHeading } from '../components/ui'
import { addStarterTemplates, listTemplates } from '../lib/checklist-templates.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import type { Route } from './+types/templates'

const BAD_REQUEST = 400

export function meta() {
  return [{ title: 'Checklist templates — Portofoliu' }]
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

const LEDE =
  'A checklist template is the set of tests you ask of every business. A note copies one when ' +
  'it is attached, so what you change here never rewrites a note already written.'

function Starters({ error }: { error: string | null }) {
  return (
    <div className="space-y-6">
      <PageHeading kicker="Checklists" title="Templates" />
      {error === null ? null : <Notice tone="warn">{error}</Notice>}
      <Card className="max-w-2xl px-6 py-7">
        <p className={KICKER}>Nothing defined yet</p>
        <div className="mt-3 max-w-prose space-y-3 text-sm leading-relaxed text-ink-soft">
          <p>{LEDE}</p>
          <p>
            Two are worth having from the start: <strong>Quality compounder</strong>, the eight
            things a business has to demonstrate, and <strong>Downside-first</strong>, the same
            reading from the other end. Both are yours to edit once they exist.
          </p>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <Form method="post">
            <Button>Add the starter templates</Button>
          </Form>
          <ButtonLink to="/templates/new">Write your own</ButtonLink>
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
        kicker="Checklists"
        title="Templates"
        aside={<ButtonLink to="/templates/new">New template</ButtonLink>}
      />
      <p className="max-w-prose text-sm leading-relaxed text-ink-soft">{LEDE}</p>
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
                  {template.items.length} {template.items.length === 1 ? 'item' : 'items'}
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
