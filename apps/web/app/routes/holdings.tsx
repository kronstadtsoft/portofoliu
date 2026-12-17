import { data, Link, redirect } from 'react-router'
import { Gain, HoldingTable, QuietSection } from '../components/holdings-ledger'
import { RouteErrorBoundary } from '../components/route-error'
import {
  ButtonLink,
  EmptyState,
  KICKER,
  Money,
  Notice,
  PageHeading,
  QUIET_LINK,
  SavedNotice,
} from '../components/ui'
import type { HoldingDoc } from '../lib/cms-docs.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { rounded } from '../lib/formats'
import { type GainTotal, type GroupMode, groupModeOf, shapeHoldings } from '../lib/holdings-data'
import { savedOf } from '../lib/ledger-fields'
import { writeDoc } from '../lib/ledger-write.server'
import { failureText, WRITE_FALLBACK } from '../lib/payload-errors'
import { computePortfolio } from '../lib/portfolio.server'
import { isRowId } from '../lib/row.server'
import type { Route } from './+types/holdings'

export function meta() {
  return [{ title: 'Holdings — Portofoliu' }]
}

function noticeFor(params: URLSearchParams, holdings: readonly HoldingDoc[]): string | null {
  const saved = savedOf(params)
  if (saved?.kind === 'deleted') {
    return 'Deleted the holding.'
  }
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
    return data({ error: failureText(result.failure, WRITE_FALLBACK) }, { status: 400 })
  }
  throw redirect(`/holdings?saved=reopened&id=${id}`)
}

export const ErrorBoundary = RouteErrorBoundary

function toggleClass(active: boolean): string {
  const base = 'whitespace-nowrap rounded-[5px] px-3 py-1.5 text-sm'
  return active
    ? `${base} bg-accent-wash font-medium text-accent`
    : `${base} text-ink-soft transition-colors hover:text-ink`
}

function GroupToggle({ mode }: { mode: GroupMode }) {
  return (
    <nav
      aria-label="Group holdings"
      className="flex gap-0.5 rounded-md border border-hairline p-0.5"
    >
      <Link
        to="/holdings?group=account"
        aria-current={mode === 'account' ? 'page' : undefined}
        className={toggleClass(mode === 'account')}
      >
        By account
      </Link>
      <Link
        to="/holdings?group=category"
        aria-current={mode === 'category' ? 'page' : undefined}
        className={toggleClass(mode === 'category')}
      >
        By category
      </Link>
    </nav>
  )
}

const GAIN_LABEL = 'Gain on cost, at today’s rates'

function GainSummary({ gain, baseCurrency }: { gain: GainTotal; baseCurrency: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <div>
        <p className={KICKER}>{GAIN_LABEL}</p>
        <p className="mt-1 text-xs text-ink-faint">
          Covers {gain.covered} of {gain.of} holding{plural(gain.of)}: those with a cost basis in
          the currency they are valued in, or in {baseCurrency}.
        </p>
      </div>
      <p className="text-right">
        <span className={rounded(gain.amount, 2) > 0 ? 'text-up' : ''}>
          {rounded(gain.amount, 2) > 0 ? '+' : ''}
          <Money amount={gain.amount} currency={baseCurrency} />
        </span>
        {gain.pct === null ? null : (
          <Gain
            gain={{ amount: gain.amount, currency: baseCurrency, pct: gain.pct }}
            className="ml-3 text-sm"
          />
        )}
      </p>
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
  const { archivedCount, archivedTotal, baseCurrency, closedCount, gain, groups, mode, showCost } =
    loaderData
  const here = mode === 'category' ? '/holdings?group=category' : '/holdings'
  return (
    <div className="space-y-8">
      <PageHeading
        title="Holdings"
        aside={
          <>
            <GroupToggle mode={mode} />
            <ButtonLink to="/holdings/new">Add holding</ButtonLink>
          </>
        }
      />

      <p className="-mt-4 text-xs text-ink-faint">
        {loaderData.valuedAt === null ? null : <>Valued {loaderData.valuedAt} · </>}
        {stampLine(loaderData)} ·{' '}
        <Link to="/accounts" className={QUIET_LINK}>
          Manage accounts
        </Link>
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
        <HoldingTable
          groups={groups}
          baseCurrency={baseCurrency}
          owned={loaderData.owned}
          showCost={showCost}
          label={mode === 'category' ? 'Holdings by category' : 'Holdings by account'}
        />
      ) : null}

      {loaderData.holdingCount > 0 ? (
        <div className="flex items-baseline justify-between border-t border-hairline pt-4">
          <span className={KICKER}>Total</span>
          <Money amount={loaderData.total} currency={baseCurrency} className="text-lg" />
        </div>
      ) : null}

      {gain === null ? null : <GainSummary gain={gain} baseCurrency={baseCurrency} />}

      {archivedTotal === 0 ? null : (
        <p className="-mt-6 text-right text-xs text-ink-faint">
          includes <Money amount={archivedTotal} currency={baseCurrency} /> net in archived accounts
        </p>
      )}

      {archivedCount > 0 ? (
        <QuietSection
          summary={`Archived accounts · ${archivedCount} holding${plural(archivedCount)}`}
        >
          <HoldingTable
            groups={loaderData.archivedGroups}
            baseCurrency={baseCurrency}
            owned={loaderData.owned}
            showCost={showCost}
            label="Holdings in archived accounts"
            muted={true}
          />
        </QuietSection>
      ) : null}

      {closedCount > 0 ? (
        <QuietSection summary={`Closed · ${closedCount} holding${plural(closedCount)}`}>
          <HoldingTable
            groups={loaderData.closedGroups}
            baseCurrency={baseCurrency}
            owned={loaderData.owned}
            showCost={showCost}
            label="Closed holdings"
            muted={true}
          />
        </QuietSection>
      ) : null}
    </div>
  )
}
