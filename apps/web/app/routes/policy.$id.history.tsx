import { POLICY_STATUS_LABELS } from '@portfolio/shared'
import { Link } from 'react-router'
import { RouteErrorBoundary } from '../components/route-error'
import { AccentLink, EmptyState, KICKER, PageHeading } from '../components/ui'
import { counted, said, t } from '../i18n/text'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatStamp } from '../lib/formats'
import { memberTimeZone } from '../lib/member-settings.server'
import { listVersions, readPolicy } from '../lib/policy.server'
import { requireRowId } from '../lib/row.server'
import type { Route } from './+types/policy.$id.history'

export function meta({ loaderData }: Route.MetaArgs) {
  const title = loaderData === undefined ? t('Methodology') : loaderData.title
  return [{ title: t('{title} — history — Portofoliu', { title }) }]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const [policy, timeZone] = await Promise.all([readPolicy(cms, id), memberTimeZone(context)])
  const versions = await listVersions(cms, policy)
  const newest = versions[0]?.id ?? null
  const runnerUp = versions[1]?.id ?? null
  return {
    id,
    title: policy.title,
    rows: versions.map((version) => ({
      id: version.id,
      title: version.title,
      status: version.status,
      savedAt: formatStamp(version.savedAt, timeZone),
      compareTo: otherSide(version.id, newest, runnerUp),
    })),
  }
}

function otherSide(rowId: number, newest: number | null, runnerUp: number | null): number {
  if (rowId !== newest) {
    return newest ?? rowId
  }
  return runnerUp ?? rowId
}

export const ErrorBoundary = RouteErrorBoundary

export default function PolicyHistory({ loaderData }: Route.ComponentProps) {
  const { id, rows } = loaderData
  return (
    <div className="space-y-7">
      <PageHeading
        kicker={t('Methodology')}
        title={loaderData.title}
        aside={<AccentLink to="/policy">{t('Back to the current document')}</AccentLink>}
      />
      {rows.length === 0 ? (
        <EmptyState title={t('No history yet')}>
          {t(
            'Every save from here on keeps the text it replaced. This document has been saved once, so there is nothing to compare it against.',
          )}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-hairline border-t border-hairline">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-3 py-3">
              <span className="text-sm">
                {row.savedAt ?? t('Undated')}
                <span className="ml-2 text-xs text-ink-faint">
                  {row.title} · {said(POLICY_STATUS_LABELS[row.status])}
                </span>
              </span>
              {row.compareTo === row.id ? null : (
                <Link
                  to={`/policy/${id}/compare?a=${row.id}&b=${row.compareTo}`}
                  className="text-xs text-ink-faint underline-offset-2 hover:text-ink hover:underline"
                >
                  {t('Compare')}
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className={KICKER}>{counted(rows.length, 'saved version', 'saved versions')}</p>
    </div>
  )
}
