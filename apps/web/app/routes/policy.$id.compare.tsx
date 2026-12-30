import { Form } from 'react-router'
import { SelectField } from '../components/form'
import { isRichTextEmpty, RichText } from '../components/richtext'
import { RouteErrorBoundary } from '../components/route-error'
import { AccentLink, Button, Card, EmptyState, KICKER, PageHeading } from '../components/ui'
import { t } from '../i18n/text'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatStamp } from '../lib/formats'
import { memberTimeZone } from '../lib/member-settings.server'
import { listVersions, readPolicy } from '../lib/policy.server'
import { type PolicyVersion, versionLabels } from '../lib/policy-fields'
import { requireRowId } from '../lib/row.server'
import type { SelectOption } from '../lib/select-options'
import type { Route } from './+types/policy.$id.compare'

interface Side {
  readonly id: number
  readonly savedAt: string | null
  readonly title: string
  readonly body: unknown
}

function sideOf(
  versions: readonly PolicyVersion[],
  wanted: string | null,
  fallback: number,
): Side | null {
  const asked = Number(wanted)
  const picked = versions.find((version) => version.id === asked) ?? versions[fallback]
  if (picked === undefined) {
    return null
  }
  return { id: picked.id, savedAt: picked.savedAt, title: picked.title, body: picked.body }
}

export function meta({ loaderData }: Route.MetaArgs) {
  const title = loaderData === undefined ? t('Methodology') : loaderData.title
  return [{ title: t('{title} — compare — Portofoliu', { title }) }]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const [policy, timeZone] = await Promise.all([readPolicy(cms, id), memberTimeZone(context)])
  const versions = await listVersions(cms, policy)
  const asked = new URL(request.url).searchParams
  return {
    id,
    title: policy.title,
    timeZone,
    options: versionLabels(versions, timeZone) satisfies readonly SelectOption[],
    left: sideOf(versions, asked.get('a'), Math.min(1, versions.length - 1)),
    right: sideOf(versions, asked.get('b'), 0),
  }
}

export const ErrorBoundary = RouteErrorBoundary

function Column({ side, timeZone }: { side: Side; timeZone: string }) {
  return (
    <Card className="min-w-0 px-5 py-4">
      <p className={KICKER}>{formatStamp(side.savedAt, timeZone) ?? t('Undated')}</p>
      <p className="mt-1 text-sm text-ink-soft">{side.title}</p>
      <div className="mt-4 border-t border-hairline pt-4">
        {isRichTextEmpty(side.body) ? (
          <p className="text-sm text-ink-faint">{t('This version was empty.')}</p>
        ) : (
          <RichText value={side.body} />
        )}
      </div>
    </Card>
  )
}

export default function ComparePolicy({ loaderData }: Route.ComponentProps) {
  const { id, options, left, right, timeZone } = loaderData
  return (
    <div className="space-y-7">
      <PageHeading
        kicker={t('Methodology')}
        title={loaderData.title}
        aside={<AccentLink to={`/policy/${id}/history`}>{t('Back to history')}</AccentLink>}
      />
      {left === null || right === null ? (
        <EmptyState title={t('Nothing to compare')}>
          {t('This document has no saved versions to set side by side yet.')}
        </EmptyState>
      ) : (
        <>
          <Form method="get" className="flex flex-wrap items-end gap-4">
            <div className="min-w-44 flex-1">
              <SelectField
                label={t('Left')}
                name="a"
                options={options}
                defaultValue={String(left.id)}
                required={true}
              />
            </div>
            <div className="min-w-44 flex-1">
              <SelectField
                label={t('Right')}
                name="b"
                options={options}
                defaultValue={String(right.id)}
                required={true}
              />
            </div>
            <Button variant="quiet">{t('Compare')}</Button>
          </Form>
          <div className="grid gap-5 lg:grid-cols-2">
            <Column side={left} timeZone={timeZone} />
            <Column side={right} timeZone={timeZone} />
          </div>
        </>
      )}
    </div>
  )
}
