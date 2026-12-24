import { chunks, holdingCount, rowCount, searchHoldings, splitOf } from '@portfolio/shared'
import { type ReactNode, useState } from 'react'
import { data, Form, Link, redirect } from 'react-router'
import { useAmounts } from '../components/amounts'
import { SEARCH_INPUT } from '../components/form'
import { Gain, HoldingTable, Quantity, QuietSection } from '../components/holdings-ledger'
import { RouteErrorBoundary } from '../components/route-error'
import {
  Button,
  ButtonLink,
  EmptyState,
  KICKER,
  Money,
  Notice,
  PageHeading,
  QUIET_LINK,
  SavedNotice,
} from '../components/ui'
import {
  asRelationId,
  type HoldingDoc,
  type HoldingVersionRow,
  listHoldingVersions,
  noteIdsBySymbol,
  readMarket,
  toHolding,
  wasSymbolUnverified,
} from '../lib/cms-docs.server'
import { asRecord } from '../lib/cms-json'
import { type CmsReader, cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { rounded } from '../lib/formats'
import { type GainTotal, type GroupMode, groupModeOf, shapeHoldings } from '../lib/holdings-data'
import { importedNotice } from '../lib/holdings-import'
import { savedOf, shouldRefreshHoldingReopen } from '../lib/ledger-fields'
import { writeDoc } from '../lib/ledger-write.server'
import { failureText, WRITE_FALLBACK } from '../lib/payload-errors'
import { computePortfolio, refreshAfterSave } from '../lib/portfolio.server'
import { isRowId } from '../lib/row.server'
import {
  resolveSplitAnswer,
  type SplitAnswerRefusal,
  type SplitIntent,
  type SplitNotice,
  splitNotices,
} from '../lib/split-notices'
import type { Route } from './+types/holdings'

export function meta() {
  return [{ title: 'Holdings — Portofoliu' }]
}

function noticeFor(
  params: URLSearchParams,
  holdings: readonly HoldingDoc[],
  unverifiedSymbol: string | null = null,
): string | null {
  const imported = importedNotice(params)
  if (imported !== null) {
    return imported
  }
  const saved = savedOf(params)
  if (saved?.kind === 'deleted') {
    return 'Deleted the holding.'
  }
  const holding = holdings.find((row) => row.id === saved?.id)
  if (saved === null || holding === undefined) {
    return null
  }
  const unverifiedNote =
    unverifiedSymbol === null
      ? null
      : `${unverifiedSymbol} could not be checked because price sources were unreachable — double-check the symbol if no price arrives.`
  if (saved.kind === 'added') {
    if (
      holding.closedAt === null &&
      holding.valuation === 'price-feed' &&
      holding.lifecycle !== 'delisted' &&
      holding.symbol !== null
    ) {
      return unverifiedNote === null
        ? `Added ${holding.name}. Price on its way.`
        : `Added ${holding.name}. ${unverifiedNote}`
    }
    return `Added ${holding.name}.`
  }
  if (saved.kind === 'closed') {
    return `Closed ${holding.name}. It sits in the closed section now and stops counting toward net worth.`
  }
  if (saved.kind === 'reopened') {
    return `Reopened ${holding.name}.`
  }
  return unverifiedNote === null
    ? `Updated ${holding.name}.`
    : `Updated ${holding.name}. ${unverifiedNote}`
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const params = new URL(request.url).searchParams
  const mode = groupModeOf(params.get('group'))
  const [portfolio, notes] = await Promise.all([computePortfolio(cms), noteIdsBySymbol(cms)])
  const saved = savedOf(params)
  const savedHolding =
    saved !== null && (saved.kind === 'added' || saved.kind === 'updated')
      ? portfolio.holdings.find((row) => row.id === saved.id)
      : undefined
  const savedValuation =
    savedHolding === undefined
      ? undefined
      : portfolio.breakdown.holdings.find((entry) => entry.holdingId === savedHolding.id)
  const checkUnverified =
    savedHolding !== undefined &&
    savedHolding.closedAt === null &&
    savedHolding.valuation === 'price-feed' &&
    savedHolding.lifecycle !== 'delisted' &&
    savedHolding.symbol !== null &&
    (savedValuation === undefined || savedValuation.unitPrice === null)

  const appliedSplitHoldings = portfolio.holdings.filter((holding) => {
    const split = splitOf(holding, portfolio.splits)
    return split !== undefined && holding.splitDecisions[split.at] === 'applied'
  })

  const [unverified, versionsByHolding] = await Promise.all([
    checkUnverified && savedHolding.symbol !== null
      ? wasSymbolUnverified(cms, savedHolding.symbol, savedHolding.updatedAt)
      : Promise.resolve(false),
    listVersionsForHoldings(cms, appliedSplitHoldings),
  ])

  return {
    ...shapeHoldings(portfolio, mode, notes),
    splits: splitNotices(
      portfolio.holdings,
      portfolio.splits,
      portfolio.timeZone,
      versionsByHolding,
    ).filter((split) => !split.applied || split.undoable),
    notice: noticeFor(
      params,
      portfolio.holdings,
      unverified ? (savedHolding?.symbol ?? null) : null,
    ),
  }
}

const VERSION_FETCH_BATCH_SIZE = 4

async function listVersionsForHoldings(
  cms: CmsReader,
  holdings: readonly HoldingDoc[],
): Promise<ReadonlyMap<number, readonly HoldingVersionRow[] | null>> {
  const versionsByHolding = new Map<number, readonly HoldingVersionRow[] | null>()
  for (const batch of chunks(holdings, VERSION_FETCH_BATCH_SIZE)) {
    const entries = await Promise.all(
      batch.map(
        async (holding) => [holding.id, await listHoldingVersions(cms, holding.id)] as const,
      ),
    )
    for (const [id, versions] of entries) {
      versionsByHolding.set(id, versions)
    }
  }
  return versionsByHolding
}

const SPLIT_INTENTS: ReadonlySet<string> = new Set(['split-apply', 'split-keep', 'split-undo'])

const SPLIT_REFUSAL_MESSAGE: Record<SplitAnswerRefusal, string> = {
  stale: 'That split was already answered, or the holding changed. Nothing was saved.',
  'quantity-changed':
    'This holding’s quantity changed after the split was applied, so undoing it automatically would overwrite your later edit. Update the quantity by hand instead.',
  'history-unavailable':
    'This holding’s pre-split quantity could not be verified from version history, so automatic undo is unavailable. Edit the holding’s quantity by hand instead.',
  'rounds-to-zero':
    'Applying this reverse split would round the holding’s quantity down to 0. Edit the holding’s quantity by hand instead.',
}

async function answerSplit(cms: CmsReader, id: string, form: FormData, intent: SplitIntent) {
  const record = asRecord(await cms.readMaybe(`/api/holdings/${id}?depth=0`))
  const holding = record === null ? null : toHolding(record)
  if (holding === null || holding.symbol === null) {
    return data({ error: SPLIT_REFUSAL_MESSAGE.stale }, { status: 400 })
  }
  const [{ splits }, versions] = await Promise.all([
    readMarket(cms, [holding.symbol], { rates: false }),
    intent === 'split-undo' ? listHoldingVersions(cms, id) : Promise.resolve(null),
  ])
  const answer = resolveSplitAnswer(
    holding,
    splits.get(holding.symbol),
    String(form.get('splitAt') ?? ''),
    intent,
    versions,
  )
  if (!answer.ok) {
    return data({ error: SPLIT_REFUSAL_MESSAGE[answer.reason] }, { status: 400 })
  }
  const result = await writeDoc(
    cms,
    `/api/holdings/${id}`,
    'PATCH',
    { quantity: answer.quantity, splitDecisions: answer.splitDecisions },
    {
      editedFrom: holding.updatedAt ?? '',
    },
  )
  if (!result.ok) {
    return data({ error: failureText(result.failure, WRITE_FALLBACK) }, { status: 400 })
  }
  throw redirect('/holdings')
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env, ctx } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const id = String(form.get('id') ?? '')
  const intent = String(form.get('intent') ?? '')
  if (isRowId(id) && SPLIT_INTENTS.has(intent)) {
    return answerSplit(cms, id, form, intent as SplitIntent)
  }
  if (intent !== 'reopen' || !isRowId(id)) {
    return data({ error: 'That holding makes no sense.' }, { status: 400 })
  }
  const existing = asRecord(await cms.readMaybe(`/api/holdings/${id}?depth=0`))
  const result = await writeDoc(cms, `/api/holdings/${id}`, 'PATCH', { closedAt: null })
  if (!result.ok) {
    return data({ error: failureText(result.failure, WRITE_FALLBACK) }, { status: 400 })
  }
  const before = existing === null ? null : toHolding(existing)
  if (before !== null && shouldRefreshHoldingReopen(before)) {
    ctx.waitUntil(
      refreshAfterSave(env, asRelationId(existing?.['owner']) ?? result.owner ?? request),
    )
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
          Covers {gain.covered} of {holdingCount(gain.of)}: those with a cost basis in the currency
          they are valued in, or in {baseCurrency}.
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

function SplitAnswer({
  split,
  intent,
  children,
}: {
  split: SplitNotice
  intent: SplitIntent
  children: ReactNode
}) {
  return (
    <Form method="post" className="inline">
      <input type="hidden" name="id" value={split.holdingId} />
      <input type="hidden" name="splitAt" value={split.splitAt} />
      <Button name="intent" value={intent} variant={intent === 'split-apply' ? 'primary' : 'quiet'}>
        {children}
      </Button>
    </Form>
  )
}

function SplitNoticeCard({ split }: { split: SplitNotice }) {
  const { hidden } = useAmounts()
  const quantity = <Quantity quantity={split.quantity} />
  const adjusted = <Quantity quantity={split.adjusted} />
  const tone = split.applied ? 'border-hairline' : 'border-flag/70'
  return (
    <section className={`rounded-md border bg-surface px-5 py-4 text-ink-soft ${tone}`}>
      <h2 className={`mb-1 ${KICKER}`}>{`${split.symbol} split ${split.ratio} on ${split.day}`}</h2>
      <p className="max-w-lg text-sm leading-relaxed">
        {split.applied ? (
          <>
            {split.name} now counts {adjusted}, adjusted from {quantity} for the split.
          </>
        ) : (
          <>
            {split.name} was recorded with {quantity} before the split. If your broker now shows{' '}
            {adjusted}, adjust it here; the cost basis stays the same.
          </>
        )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {split.applied ? (
          <SplitAnswer split={split} intent="split-undo">
            {hidden ? 'Undo the split' : <>Undo: back to {quantity}</>}
          </SplitAnswer>
        ) : (
          <>
            <SplitAnswer split={split} intent="split-apply">
              {hidden ? 'Apply the split' : <>Make it {adjusted}</>}
            </SplitAnswer>
            <SplitAnswer split={split} intent="split-keep">
              {hidden ? 'Keep as recorded' : <>Keep {quantity}</>}
            </SplitAnswer>
          </>
        )}
      </div>
    </section>
  )
}

function stampLine(loaderData: Route.ComponentProps['loaderData']): string {
  const parts = [`base ${loaderData.baseCurrency}`]
  if (loaderData.lastSnapshot !== null) {
    parts.push(`last daily total ${loaderData.lastSnapshot}`)
  }
  return parts.join(' · ')
}

function SearchBox({
  query,
  onChange,
  found,
}: {
  query: string
  onChange: (query: string) => void
  found: number | null
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-print="hide">
      <input
        type="search"
        aria-label="Search holdings"
        placeholder="Search by name, symbol, account or kind"
        autoComplete="off"
        value={query}
        onChange={(event) => {
          onChange(event.target.value)
        }}
        className={`w-full max-w-sm ${SEARCH_INPUT}`}
      />
      <p role="status" className="text-xs text-ink-soft">
        {found === null
          ? null
          : found === 0
            ? 'No holding matches'
            : `${holdingCount(found)} found`}
      </p>
    </div>
  )
}

export default function Holdings({ actionData, loaderData }: Route.ComponentProps) {
  const { archivedTotal, baseCurrency, gain, mode, showCost } = loaderData
  const [query, setQuery] = useState('')
  const { searching, groups, archivedGroups, closedGroups, count, total } = searchHoldings(
    loaderData,
    query,
  )
  const here = mode === 'category' ? '/holdings?group=category' : '/holdings'
  return (
    <div className="space-y-8">
      <PageHeading
        title="Holdings"
        aside={
          <>
            <GroupToggle mode={mode} />
            <ButtonLink to="/holdings/import" variant="quiet">
              Import
            </ButtonLink>
            <ButtonLink to="/holdings/new">Add holding</ButtonLink>
          </>
        }
      />

      <p className="-mt-4 text-xs text-ink-faint">
        {loaderData.valuedAt === null ? null : <>Valued {loaderData.valuedAt} · </>}
        {stampLine(loaderData)} ·{' '}
        <Link to="/accounts" className={QUIET_LINK}>
          Manage accounts
        </Link>{' '}
        ·{' '}
        <Link to="/transactions" className={QUIET_LINK}>
          Transactions and income
        </Link>
      </p>

      {actionData === undefined ? null : <Notice tone="alert">{actionData.error}</Notice>}

      {loaderData.splits.map((split) => (
        <SplitNoticeCard key={`${split.holdingId}:${split.splitAt}`} split={split} />
      ))}

      {loaderData.notice === null ? null : <SavedNotice to={here}>{loaderData.notice}</SavedNotice>}

      {loaderData.holdingCount === 0 ? (
        <EmptyState
          title="Nothing held yet"
          action={<ButtonLink to="/holdings/new">Add a holding</ButtonLink>}
        >
          Add the first holding, in a bank or brokerage account or held directly. It appears here,
          grouped by account.
        </EmptyState>
      ) : (
        <SearchBox query={query} onChange={setQuery} found={searching ? count : null} />
      )}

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
          <span className={KICKER}>{searching ? 'Total found' : 'Total'}</span>
          <Money
            amount={searching ? total : loaderData.total}
            currency={baseCurrency}
            className="text-lg"
          />
        </div>
      ) : null}

      {gain === null || searching ? null : <GainSummary gain={gain} baseCurrency={baseCurrency} />}

      {archivedTotal === 0 || searching ? null : (
        <p className="-mt-6 text-right text-xs text-ink-faint">
          includes <Money amount={archivedTotal} currency={baseCurrency} /> net in archived accounts
        </p>
      )}

      {archivedGroups.length > 0 ? (
        <QuietSection
          summary={`Archived accounts · ${holdingCount(rowCount(archivedGroups))}`}
          open={searching}
        >
          <HoldingTable
            groups={archivedGroups}
            baseCurrency={baseCurrency}
            owned={loaderData.owned}
            showCost={showCost}
            label="Holdings in archived accounts"
            muted={true}
          />
        </QuietSection>
      ) : null}

      {closedGroups.length > 0 ? (
        <QuietSection summary={`Closed · ${holdingCount(rowCount(closedGroups))}`} open={searching}>
          <HoldingTable
            groups={closedGroups}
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
