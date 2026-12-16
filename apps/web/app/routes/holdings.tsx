import { data, Link, redirect } from 'react-router'
import { HoldingStack, QuietSection } from '../components/holdings-ledger'
import { RouteErrorBoundary } from '../components/route-error'
import { ButtonLink, EmptyState, Money, Notice, PageHeading, SavedNotice } from '../components/ui'
import type { HoldingDoc } from '../lib/cms-docs.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { type GroupMode, groupModeOf, shapeHoldings } from '../lib/holdings-data'
import { savedOf } from '../lib/ledger-fields'
import { writeDoc } from '../lib/ledger-write.server'
import { WRITE_FALLBACK } from '../lib/payload-errors'
import { computePortfolio } from '../lib/portfolio.server'
import { isRowId } from '../lib/row.server'
import type { Route } from './+types/holdings'

export function meta() {
  return [{ title: 'Holdings — Portofoliu' }]
}

function noticeFor(params: URLSearchParams, holdings: readonly HoldingDoc[]): string | null {
  const saved = savedOf(params)
  const holding = holdings.find((row) => row.id === saved?.id)
  if (saved === null || holding === undefined) {
    return null
  }
  if (saved.kind === 'added') {
    return holding.valuation === 'price-feed'
      ? `Added ${holding.name}. Price on its way.`
      : `Added ${holding.name}.`
  }
  if (saved.kind === 'closed') {
    return `Closed ${holding.name}. It sits in the closed section now and stops counting toward net worth.`
  }
  return saved.kind === 'reopened' ? `Reopened ${holding.name}.` : `Updated ${holding.name}.`
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const params = new URL(request.url).searchParams
  const mode = groupModeOf(params.get('group'))
  const portfolio = await computePortfolio(cmsReader(env, request))
  return {
    ...shapeHoldings(portfolio, mode),
    notice: noticeFor(params, portfolio.holdings),
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const id = String(form.get('id') ?? '')
  if (form.get('intent') !== 'reopen' || !isRowId(id)) {
    return data({ error: 'That holding makes no sense.' }, { status: 400 })
  }
  const result = await writeDoc(cms, `/api/holdings/${id}`, 'PATCH', { closedAt: null })
  if (!result.ok) {
    return data({ error: result.failure.message ?? WRITE_FALLBACK }, { status: 400 })
  }
  throw redirect(`/holdings?saved=reopened&id=${id}`)
}

export const ErrorBoundary = RouteErrorBoundary

function toggleClass(active: boolean): string {
  return active
    ? 'rounded-[5px] bg-accent-wash px-3 py-1 text-sm font-medium text-accent'
    : 'rounded-[5px] px-3 py-1 text-sm text-ink-soft transition-colors hover:text-ink'
}

function GroupToggle({ mode }: { mode: GroupMode }) {
  return (
    <div className="flex gap-0.5 rounded-md border border-hairline p-0.5">
      <Link to="/holdings?group=account" className={toggleClass(mode === 'account')}>
        By account
      </Link>
      <Link to="/holdings?group=category" className={toggleClass(mode === 'category')}>
        By category
      </Link>
    </div>
  )
}

function plural(count: number): string {
  return count === 1 ? '' : 's'
}

function stampLine(loaderData: Route.ComponentProps['loaderData']): string {
  const parts = [`base ${loaderData.baseCurrency}`]
  if (loaderData.lastSnapshot !== null) {
    parts.push(`last daily total ${loaderData.lastSnapshot}`)
  }
  return parts.join(' · ')
}

export default function Holdings({ actionData, loaderData }: Route.ComponentProps) {
  const { archivedCount, archivedTotal, baseCurrency, closedCount, groups, mode, showCost } =
    loaderData
  const here = mode === 'category' ? '/holdings?group=category' : '/holdings'
  return (
    <div className="space-y-8">
      <PageHeading
        title="Holdings"
        aside={
          <>
            <Link
              to="/accounts"
              className="text-xs text-ink-faint underline-offset-2 hover:text-ink hover:underline"
            >
              Manage accounts
            </Link>
            <GroupToggle mode={mode} />
            <ButtonLink to="/holdings/new">Add holding</ButtonLink>
          </>
        }
      />

      <p className="-mt-4 text-xs text-ink-faint">
        {loaderData.valuedAt === null ? null : <>Valued {loaderData.valuedAt} · </>}
        {stampLine(loaderData)}
      </p>

      {actionData === undefined ? null : <Notice tone="alert">{actionData.error}</Notice>}

      {loaderData.notice === null ? null : <SavedNotice to={here}>{loaderData.notice}</SavedNotice>}

      {loaderData.holdingCount === 0 ? (
        <EmptyState
          title="Nothing held yet"
          action={<ButtonLink to="/holdings/new">Add a holding</ButtonLink>}
        >
          Add the first holding, in a bank or brokerage account or held directly. It appears here,
          grouped by account.
        </EmptyState>
      ) : null}

      {groups.length > 0 ? (
        <HoldingStack groups={groups} baseCurrency={baseCurrency} showCost={showCost} />
      ) : null}

      {loaderData.holdingCount > 0 ? (
        <div className="flex items-baseline justify-between border-t border-hairline pt-4">
          <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-ink-faint">
            Total
          </span>
          <Money amount={loaderData.total} currency={baseCurrency} className="text-lg" />
        </div>
      ) : null}

      {archivedTotal === 0 ? null : (
        <p className="-mt-6 text-right text-xs text-ink-faint">
          includes <Money amount={archivedTotal} currency={baseCurrency} /> net in archived accounts
        </p>
      )}

      {archivedCount > 0 ? (
        <QuietSection
          summary={`Archived accounts · ${archivedCount} holding${plural(archivedCount)}`}
        >
          <HoldingStack
            groups={loaderData.archivedGroups}
            baseCurrency={baseCurrency}
            showCost={showCost}
            muted={true}
          />
        </QuietSection>
      ) : null}

      {closedCount > 0 ? (
        <QuietSection summary={`Closed · ${closedCount} holding${plural(closedCount)}`}>
          <HoldingStack
            groups={loaderData.closedGroups}
            baseCurrency={baseCurrency}
            showCost={showCost}
            muted={true}
          />
        </QuietSection>
      ) : null}
    </div>
  )
}
