import { chunks, rowCount, searchHoldings, splitOf } from '@portfolio/shared'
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
import { phrase, rich, said, t } from '../i18n/text'
import {
  type HoldingDoc,
  type HoldingVersionRow,
  listHoldingVersions,
  noteIdsBySymbol,
  toHolding,
  wasSymbolUnverified,
} from '../lib/cms-docs.server'
import { asRecord, asRelationId } from '../lib/cms-json'
import { type CmsReader, cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { holdingCount, rounded } from '../lib/formats'
import { type GainTotal, type GroupMode, groupModeOf, shapeHoldings } from '../lib/holdings-data'
import { importedNotice } from '../lib/holdings-import'
import { savedOf, shouldRefreshHoldingReopen } from '../lib/ledger-fields'
import { writeDoc } from '../lib/ledger-write.server'
import { failureText, WRITE_FALLBACK } from '../lib/payload-errors'
import { computePortfolio, refreshAfterSave } from '../lib/portfolio.server'
import { isRowId } from '../lib/row.server'
import { answerSplit } from '../lib/split-answer.server'
import {
  SPLIT_REFUSAL_MESSAGE,
  type SplitIntent,
  type SplitNotice,
  splitNotices,
} from '../lib/split-notices'
import type { Route } from './+types/holdings'

export function meta() {
  return [{ title: t('Holdings — Portofoliu') }]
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
    return t('Deleted the holding.')
  }
  const holding = holdings.find((row) => row.id === saved?.id)
  if (saved === null || holding === undefined) {
    return null
  }
  const unverifiedNote =
    unverifiedSymbol === null
      ? null
      : t(
          '{unverifiedSymbol} could not be checked because price sources were unreachable — double-check the symbol if no price arrives.',
          { unverifiedSymbol },
        )
  if (saved.kind === 'added') {
    if (
      holding.closedAt === null &&
      holding.valuation === 'price-feed' &&
      holding.lifecycle !== 'delisted' &&
      holding.symbol !== null
    ) {
      return unverifiedNote === null
        ? t('Added {name}. Price on its way.', { name: holding.name })
        : t('Added {name}. {unverifiedNote}', { name: holding.name, unverifiedNote })
    }
    return t('Added {name}.', { name: holding.name })
  }
  if (saved.kind === 'closed') {
    return t(
      'Closed {name}. It sits in the closed section now and stops counting toward net worth.',
      { name: holding.name },
    )
  }
  if (saved.kind === 'reopened') {
    return t('Reopened {name}.', { name: holding.name })
  }
  return unverifiedNote === null
    ? t('Updated {name}.', { name: holding.name })
    : t('Updated {name}. {unverifiedNote}', { name: holding.name, unverifiedNote })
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

export async function action({ request, context }: Route.ActionArgs) {
  const { env, ctx } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const id = String(form.get('id') ?? '')
  const intent = String(form.get('intent') ?? '')
  if (isRowId(id) && SPLIT_INTENTS.has(intent)) {
    const splitAt = String(form.get('splitAt') ?? '')
    const shown = Number(form.get('quantity') ?? Number.NaN)
    const answered = await answerSplit(cms, id, splitAt, intent as SplitIntent, shown)
    if (answered.ok) {
      throw redirect('/holdings')
    }
    const error =
      'reason' in answered
        ? SPLIT_REFUSAL_MESSAGE[answered.reason]
        : failureText(answered.failure, WRITE_FALLBACK)
    return data({ error }, { status: 400 })
  }
  if (intent !== 'reopen' || !isRowId(id)) {
    return data({ error: t('That holding makes no sense.') }, { status: 400 })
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
      aria-label={t('Group holdings')}
      className="flex gap-0.5 rounded-md border border-hairline p-0.5"
    >
      <Link
        to="/holdings?group=account"
        aria-current={mode === 'account' ? 'page' : undefined}
        className={toggleClass(mode === 'account')}
      >
        {t('By account')}
      </Link>
      <Link
        to="/holdings?group=category"
        aria-current={mode === 'category' ? 'page' : undefined}
        className={toggleClass(mode === 'category')}
      >
        {t('By category')}
      </Link>
    </nav>
  )
}

const GAIN_LABEL = phrase('Gain on cost, at today’s rates')

function GainSummary({ gain, baseCurrency }: { gain: GainTotal; baseCurrency: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <div>
        <p className={KICKER}>{said(GAIN_LABEL)}</p>
        <p className="mt-1 text-xs text-ink-faint">
          {t(
            'Covers {covered} of {holdingCount}: those with a cost basis in the currency they are valued in, or in {baseCurrency}.',
            { covered: gain.covered, holdingCount: holdingCount(gain.of), baseCurrency },
          )}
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
      <input type="hidden" name="quantity" value={split.quantity} />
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
      <h2 className={`mb-1 ${KICKER}`}>
        {t('{symbol} split {ratio} on {day}', {
          symbol: split.symbol,
          ratio: split.ratio,
          day: split.day,
        })}
      </h2>
      <p className="max-w-lg text-sm leading-relaxed">
        {split.applied ? (
          <>
            {rich('{name} now counts {adjusted}, adjusted from {quantity} for the split.', {
              name: split.name,
              adjusted,
              quantity,
            })}
          </>
        ) : (
          <>
            {rich(
              '{name} was recorded with {quantity} before the split. If your broker now shows {adjusted}, adjust it here; the cost basis stays the same.',
              { name: split.name, quantity, adjusted },
            )}
          </>
        )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {split.applied ? (
          <SplitAnswer split={split} intent="split-undo">
            {hidden ? t('Undo the split') : <>{rich('Undo: back to {quantity}', { quantity })}</>}
          </SplitAnswer>
        ) : (
          <>
            <SplitAnswer split={split} intent="split-apply">
              {hidden ? t('Apply the split') : <>{rich('Make it {adjusted}', { adjusted })}</>}
            </SplitAnswer>
            <SplitAnswer split={split} intent="split-keep">
              {hidden ? t('Keep as recorded') : <>{rich('Keep {quantity}', { quantity })}</>}
            </SplitAnswer>
          </>
        )}
      </div>
    </section>
  )
}

function stampLine(loaderData: Route.ComponentProps['loaderData']): string {
  const parts = [t('base {currency}', { currency: loaderData.baseCurrency })]
  if (loaderData.lastSnapshot !== null) {
    parts.push(t('last daily total {lastSnapshot}', { lastSnapshot: loaderData.lastSnapshot }))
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
        aria-label={t('Search holdings')}
        placeholder={t('Search by name, symbol, account or kind')}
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
            ? t('No holding matches')
            : t('{holdingCount} found', { holdingCount: holdingCount(found) })}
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
        title={t('Holdings')}
        aside={
          <>
            <GroupToggle mode={mode} />
            <ButtonLink to="/holdings/import" variant="quiet">
              {t('Import')}
            </ButtonLink>
            <ButtonLink to="/holdings/new">{t('Add holding')}</ButtonLink>
          </>
        }
      />

      <p className="-mt-4 text-xs text-ink-faint">
        {loaderData.valuedAt === null ? null : (
          <>{t('Valued {valuedAt} ·', { valuedAt: loaderData.valuedAt })} </>
        )}
        {stampLine(loaderData)} ·{' '}
        <Link to="/accounts" className={QUIET_LINK}>
          {t('Manage accounts')}
        </Link>{' '}
        ·{' '}
        <Link to="/transactions" className={QUIET_LINK}>
          {t('Transactions and income')}
        </Link>{' '}
        ·{' '}
        <Link to="/return" className={QUIET_LINK}>
          {t('Return')}
        </Link>{' '}
        ·{' '}
        <Link to="/exposure" className={QUIET_LINK}>
          {t('Sectors and countries')}
        </Link>
      </p>

      {actionData === undefined ? null : <Notice tone="alert">{said(actionData.error)}</Notice>}

      {loaderData.splits.map((split) => (
        <SplitNoticeCard key={`${split.holdingId}:${split.splitAt}`} split={split} />
      ))}

      {loaderData.notice === null ? null : <SavedNotice to={here}>{loaderData.notice}</SavedNotice>}

      {loaderData.holdingCount === 0 ? (
        <EmptyState
          title={t('Nothing held yet')}
          action={<ButtonLink to="/holdings/new">{t('Add a holding')}</ButtonLink>}
        >
          {t(
            'Add the first holding, in a bank or brokerage account or held directly. It appears here, grouped by account.',
          )}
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
          label={mode === 'category' ? t('Holdings by category') : t('Holdings by account')}
        />
      ) : null}

      {loaderData.holdingCount > 0 ? (
        <div className="flex items-baseline justify-between border-t border-hairline pt-4">
          <span className={KICKER}>{searching ? t('Total found') : t('Total')}</span>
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
          {rich('includes {money} net in archived accounts', {
            money: <Money amount={archivedTotal} currency={baseCurrency} />,
          })}
        </p>
      )}

      {archivedGroups.length > 0 ? (
        <QuietSection
          summary={t('Archived accounts · {holdingCount}', {
            holdingCount: holdingCount(rowCount(archivedGroups)),
          })}
          open={searching}
        >
          <HoldingTable
            groups={archivedGroups}
            baseCurrency={baseCurrency}
            owned={loaderData.owned}
            showCost={showCost}
            label={t('Holdings in archived accounts')}
            muted={true}
          />
        </QuietSection>
      ) : null}

      {closedGroups.length > 0 ? (
        <QuietSection
          summary={t('Closed · {holdingCount}', {
            holdingCount: holdingCount(rowCount(closedGroups)),
          })}
          open={searching}
        >
          <HoldingTable
            groups={closedGroups}
            baseCurrency={baseCurrency}
            owned={loaderData.owned}
            showCost={showCost}
            label={t('Closed holdings')}
            muted={true}
          />
        </QuietSection>
      ) : null}
    </div>
  )
}
