import {
  dailyMovement,
  isLiabilityKind,
  oldestOf,
  type ValuationIssue,
  withinRateLimit,
} from '@portfolio/shared'
import { Form, Link, useNavigation } from 'react-router'
import { AlertInboxCard } from '../components/alert-inbox'
import { Donut, DonutLegend, TrendLine } from '../components/charts'
import { StartYourLedger } from '../components/onboarding'
import { RouteErrorBoundary } from '../components/route-error'
import { FOLDED, Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import {
  AccentLink,
  Button,
  ButtonLink,
  Card,
  CurrencyChip,
  Dash,
  Delta,
  EmptyState,
  KICKER,
  Money,
  Notice,
  PageHeading,
  SavedNotice,
  StaleFlag,
  Stat,
} from '../components/ui'
import { acknowledgeEvent, readAlertInbox } from '../lib/alerts.server'
import { CONNECTION_QUERY, hasConnection } from '../lib/api-keys'
import { ASSISTANT_TITLE, JOINED_NOTICE } from '../lib/assistant'
import { categorySlices } from '../lib/categories'
import { listSnapshotsSince } from '../lib/cms-docs.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import {
  formatDay,
  formatQuantity,
  formatShortDay,
  formatSince,
  formatStamp,
  formatWeight,
  ISSUE_LABELS,
  OWED_WEIGHT,
  type Since,
} from '../lib/formats'
import {
  HISTORY_RANGE_LABELS,
  HISTORY_RANGES,
  type HistoryRange,
  historyOf,
  historyRangeOf,
  rangeStart,
} from '../lib/history'
import { lastConfirmedAt } from '../lib/last-confirmed'
import { HELD_DIRECTLY_LABEL, textOf } from '../lib/ledger-fields'
import { log } from '../lib/log.server'
import {
  computePortfolio,
  type Portfolio,
  type RefreshResult,
  refreshPrices,
} from '../lib/portfolio.server'
import { requireActiveUser } from '../lib/session.server'
import type { Route } from './+types/dashboard'

const UNNAMED_ACCOUNT = '—'

/** The dashboard lists the largest holdings; the full ledger lives on /holdings. */
const DASHBOARD_ROWS = 10

const WHOLE = new Intl.NumberFormat('en-IE', { maximumFractionDigits: 0 })

interface LedgerRow {
  readonly id: number
  readonly name: string
  readonly account: string
  readonly quantity: string | null
  readonly price: { readonly amount: number; readonly currency: string } | null
  readonly currency: string | null
  readonly value: number | null
  readonly owed: boolean
  readonly weight: string
  readonly tradedOn: string | null
  readonly staleSince: Since | null
  readonly reason: string | null
}

function reasonOf(issues: readonly ValuationIssue[]): string | null {
  const blocking = issues.filter((issue) => !issue.startsWith('stale-'))
  const spoken = (blocking.length > 0 ? blocking : issues).map((issue) => ISSUE_LABELS[issue])
  return spoken.length === 0 ? null : spoken.join(' · ')
}

function accountLabel(accountId: number | null, names: ReadonlyMap<number, string>): string {
  if (accountId === null) {
    return HELD_DIRECTLY_LABEL
  }
  return names.get(accountId) ?? UNNAMED_ACCOUNT
}

function toRows(
  portfolio: Portfolio,
  manualAsOf: ReadonlyMap<number, string | null>,
): readonly LedgerRow[] {
  const names = new Map(portfolio.accounts.map((account) => [account.id, account.name]))
  const { holdings, grossAssets, asOf } = portfolio.breakdown
  const valuedOn = formatShortDay(asOf)
  return holdings
    .map((holding) => {
      const manual = holding.valuation === 'manual'
      const tradedOn = formatShortDay(holding.pricedAt)
      return {
        id: holding.holdingId,
        name: holding.name,
        account: accountLabel(holding.accountId, names),
        quantity: manual ? null : formatQuantity(holding.quantity),
        price:
          manual || holding.unitPrice === null || holding.nativeCurrency === null
            ? null
            : { amount: holding.unitPrice, currency: holding.nativeCurrency },
        currency: holding.nativeCurrency,
        value: holding.value,
        owed: isLiabilityKind(holding.kind),
        weight: isLiabilityKind(holding.kind)
          ? OWED_WEIGHT
          : formatWeight(holding.value, grossAssets),
        tradedOn: tradedOn === valuedOn ? null : tradedOn,
        staleSince: formatSince(lastConfirmedAt(holding, manualAsOf)),
        reason: holding.value === null ? reasonOf(holding.issues) : null,
      }
    })
    .sort((left, right) => (right.value ?? -1) - (left.value ?? -1))
}

function dayTile(
  total: number,
  previousClose: Portfolio['previousClose'],
): { day: number | null; dayNote: string } {
  const { movement, note } = dailyMovement(total, previousClose)
  if (movement === null) {
    return { day: null, dayNote: note }
  }
  if (movement.changePct === null) {
    return {
      day: null,
      dayNote: 'the earlier day was stored at zero, so there is no percentage to report',
    }
  }
  return {
    day: movement.changePct,
    dayNote: `vs. ${formatStamp(movement.since) ?? movement.since}`,
  }
}

export function meta() {
  return [{ title: 'Net worth — Portofoliu' }]
}

interface Rest {
  readonly count: number
  readonly net: number
  readonly unvalued: number
}

/** The holdings past the first few, summed so the short list still adds up to the total. */
function restOf(rows: readonly LedgerRow[]): Rest | null {
  const rest = rows.slice(DASHBOARD_ROWS)
  if (rest.length === 0) {
    return null
  }
  return {
    count: rest.length,
    net: rest.reduce((sum, row) => sum + (row.owed ? -1 : 1) * (row.value ?? 0), 0),
    unvalued: rest.filter((row) => row.value === null).length,
  }
}

function trendLabel(
  range: HistoryRange,
  points: readonly { value: number }[],
  pct: number,
  currency: string,
): string {
  const from = WHOLE.format(points[0]?.value ?? 0)
  const to = WHOLE.format(points.at(-1)?.value ?? 0)
  const direction = pct >= 0 ? 'up' : 'down'
  return `Net worth over ${HISTORY_RANGE_LABELS[range].toLowerCase()}: from ${from} to ${to} ${currency}, ${direction} ${Math.abs(pct).toFixed(1)}%`
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const params = new URL(request.url).searchParams
  const range = historyRangeOf(params.get('range'))
  const now = new Date()
  const since = rangeStart(range, now)
  const [portfolio, inbox] = await Promise.all([computePortfolio(cms), readAlertInbox(cms, now)])
  const { breakdown, previousClose, excludedSnapshots } = portfolio
  const holdingCount = breakdown.holdings.length
  if (holdingCount === 0) {
    const connected = hasConnection(await cms.read(CONNECTION_QUERY).catch(() => null))
    return { empty: true as const, connected, accountCount: portfolio.accounts.length, inbox }
  }
  const stored =
    range === '30d'
      ? portfolio.snapshots
      : await listSnapshotsSince(cms, since ?? '1970-01-01T00:00:00.000Z')
  const fromStore = historyOf(stored, breakdown.baseCurrency, since)
  const history = range === '30d' ? { ...fromStore, excluded: excludedSnapshots } : fromStore
  const total = breakdown.netWorth
  const asOf = formatStamp(breakdown.asOf) ?? 'an unknown time'
  const manualAsOf = new Map(portfolio.holdings.map((row) => [row.id, row.manualValueAsOf]))
  const lastConfirmed = breakdown.holdings.map((holding) => lastConfirmedAt(holding, manualAsOf))
  const rows = toRows(portfolio, manualAsOf)

  return {
    empty: false as const,
    joined: params.get('saved') === 'joined',
    inbox,
    baseCurrency: breakdown.baseCurrency,
    totalValue: total,
    grossAssets: breakdown.grossAssets,
    liabilities: breakdown.totalLiabilities,
    asOf,
    staleSince: formatSince(oldestOf(lastConfirmed)),
    staleCount: breakdown.staleCount,
    valuedCount: breakdown.valuedCount,
    unvaluedCount: breakdown.unvaluedCount,
    ...dayTile(total, previousClose),
    slices: categorySlices(breakdown.byKind),
    range,
    history: {
      ...history,
      from: formatDay(history.points[0]?.date ?? null) ?? '',
      label:
        history.changePct === null
          ? ''
          : trendLabel(range, history.points, history.changePct, breakdown.baseCurrency),
    },
    rows: rows.slice(0, DASHBOARD_ROWS),
    rest: restOf(rows),
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const user = await requireActiveUser(env, request)
  const form = await request.formData()
  if (textOf(form, 'intent') !== 'acknowledge') {
    const allowed = await withinRateLimit({
      binding: 'EXPORT_LIMITER',
      key: `refresh:${user.id}`,
      limiter: env.EXPORT_LIMITER,
      log,
    })
    if (!allowed) {
      return {
        state: 'failed',
        message: 'Please wait a minute before refreshing prices again.',
      } satisfies RefreshResult
    }
    return await refreshPrices(env)
  }
  const refused = await acknowledgeEvent(cmsReader(env, request), form)
  const cleared: RefreshResult =
    refused === null ? { state: 'ok', message: 'Cleared.' } : { state: 'failed', message: refused }
  return cleared
}

export const ErrorBoundary = RouteErrorBoundary

function RefreshButton() {
  const navigation = useNavigation()
  const busy =
    navigation.formMethod !== undefined && (navigation.formData?.get('intent') ?? null) === null
  return (
    <Form method="post" className="contents">
      <Button variant="quiet" disabled={busy}>
        {busy ? 'Refreshing…' : 'Refresh prices'}
      </Button>
    </Form>
  )
}

function QuantityCell({ quantity }: { quantity: string | null }) {
  if (quantity === null) {
    return (
      <span className="text-ink-faint" title="Valued by hand, not per unit">
        —
      </span>
    )
  }
  return <span className="tnum font-mono">{quantity}</span>
}

function RangeLinks({ range }: { range: HistoryRange }) {
  return (
    <nav aria-label="Trend range" className="flex flex-wrap gap-x-1 gap-y-1" data-print="hide">
      {HISTORY_RANGES.map((option) => (
        <Link
          key={option}
          to={option === '30d' ? '/' : `/?range=${option}`}
          preventScrollReset={true}
          aria-current={option === range ? 'page' : undefined}
          className={`relative rounded-[5px] px-2 py-1 text-xs whitespace-nowrap after:absolute after:-inset-y-2 after:inset-x-0 after:content-[''] ${
            option === range
              ? 'bg-accent-wash font-medium text-accent'
              : 'text-ink-soft hover:text-ink'
          }`}
        >
          {HISTORY_RANGE_LABELS[option]}
        </Link>
      ))}
    </nav>
  )
}

type Loaded = Extract<Route.ComponentProps['loaderData'], { empty: false }>

function TrendCard({
  range,
  history,
  baseCurrency,
}: {
  range: HistoryRange
  history: Loaded['history']
  baseCurrency: string
}) {
  const notes: string[] = []
  if (history.missing > 0) {
    notes.push(
      `${history.points.length} daily totals over ${history.days} days; a day without one is drawn straight across`,
    )
  }
  if (history.excluded > 0) {
    notes.push(
      `${history.excluded} total${history.excluded === 1 ? '' : 's'} in another base currency left out, since comparing ${history.excluded === 1 ? 'it' : 'them'} with ${baseCurrency} would report the currency change as a gain`,
    )
  }
  return (
    <Card className="flex flex-col gap-4 p-6 max-sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={KICKER}>Trend</h2>
        <RangeLinks range={range} />
      </div>
      {history.changePct === null ? (
        <p className="max-w-sm text-sm leading-relaxed text-ink-soft">
          {range === '30d'
            ? `The trend needs two daily totals in ${baseCurrency}. One is written each night, so the line appears tomorrow.`
            : `There are not yet two daily totals in ${baseCurrency} in this range.`}
        </p>
      ) : (
        <>
          <TrendLine points={history.points} label={history.label} />
          <p className="text-xs text-ink-soft">
            since {history.from} · <Delta pct={history.changePct} />
          </p>
        </>
      )}
      {notes.length === 0 ? null : (
        <p className="text-xs leading-relaxed text-ink-faint">{notes.join('. ')}.</p>
      )}
    </Card>
  )
}

function AccountCell({ account }: { account: string }) {
  return (
    <span className="block max-w-[14rem] truncate" title={account}>
      {account}
    </span>
  )
}

function HoldingRow({ row, baseCurrency }: { row: LedgerRow; baseCurrency: string }) {
  return (
    <Row>
      <Td>
        <span className="flex flex-wrap items-center gap-1.5 [overflow-wrap:anywhere]">
          {row.name}
          {row.currency === null ? null : <CurrencyChip code={row.currency} />}
        </span>
        <span
          className={`mt-0.5 line-clamp-1 text-xs text-ink-faint [overflow-wrap:anywhere] ${FOLDED.lg}`}
          title={row.account}
        >
          {row.account}
        </span>
        {row.staleSince === null ? null : <StaleFlag since={row.staleSince} />}
        {row.reason === null ? null : (
          <span className="block text-xs text-flag">Unvalued: {row.reason}</span>
        )}
      </Td>
      <Td collapse="lg">
        <AccountCell account={row.account} />
      </Td>
      <Td align="right" collapse="lg">
        <QuantityCell quantity={row.quantity} />
      </Td>
      <Td align="right" collapse="lg">
        {row.price === null ? (
          <Dash />
        ) : (
          <span className="inline-flex flex-col items-end gap-0.5">
            <Money amount={row.price.amount} currency={row.price.currency} />
            {row.tradedOn === null ? null : (
              <span className="text-xs text-ink-faint">traded {row.tradedOn}</span>
            )}
          </span>
        )}
      </Td>
      <Td align="right">
        {row.value === null ? (
          <span className="text-flag">unvalued</span>
        ) : (
          <Money amount={row.value} currency={baseCurrency} owed={row.owed} whole={true} />
        )}
      </Td>
      <Td align="right" flush={true}>
        <span className="tnum font-mono text-ink-soft">{row.weight}</span>
      </Td>
    </Row>
  )
}

function RestRow({ rest, baseCurrency }: { rest: Rest; baseCurrency: string }) {
  return (
    <tr>
      <td className="py-3 pr-3 sm:pr-4">
        <Link
          to="/holdings"
          className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
        >
          {rest.count} more holding{rest.count === 1 ? '' : 's'}
        </Link>
        {rest.unvalued === 0 ? null : (
          <span className="ml-2 text-xs text-flag">{rest.unvalued} unvalued</span>
        )}
      </td>
      <td colSpan={3} className="max-lg:hidden" />
      <td className="py-3 pr-3 text-right sm:pr-4">
        <Money amount={rest.net} currency={baseCurrency} whole={true} className="text-ink-soft" />
      </td>
      <td />
    </tr>
  )
}

function ActionNotice({ actionData }: { actionData: Route.ComponentProps['actionData'] }) {
  if (actionData === undefined || actionData.state === 'ok') {
    return null
  }
  return (
    <Notice tone={actionData.state === 'skipped' ? 'quiet' : 'alert'}>{actionData.message}</Notice>
  )
}

export default function Dashboard({ loaderData, actionData }: Route.ComponentProps) {
  if (loaderData.empty) {
    return (
      <div className="space-y-8">
        <PageHeading title="Net worth" />
        <ActionNotice actionData={actionData} />
        <AlertInboxCard inbox={loaderData.inbox} />
        <StartYourLedger
          hasAccounts={loaderData.accountCount > 0}
          connected={loaderData.connected}
        />
      </div>
    )
  }
  const {
    joined,
    inbox,
    baseCurrency,
    totalValue,
    grossAssets,
    liabilities,
    asOf,
    staleSince,
    staleCount,
    valuedCount,
    unvaluedCount,
    day,
    dayNote,
    slices,
    range,
    history,
    rows,
    rest,
  } = loaderData

  return (
    <div className="space-y-8">
      <PageHeading
        title="Net worth"
        aside={
          <>
            <ButtonLink to="/holdings/new">Add holding</ButtonLink>
            <RefreshButton />
          </>
        }
      />

      {joined ? (
        <SavedNotice to="/">
          {JOINED_NOTICE} <AccentLink to="/assistant">{ASSISTANT_TITLE}</AccentLink>
        </SavedNotice>
      ) : null}

      <ActionNotice actionData={actionData} />

      <section aria-label="Net worth">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <Money
            amount={totalValue}
            currency={baseCurrency}
            whole={true}
            display={true}
            className="text-[2.5rem] font-medium leading-none tracking-tightest sm:text-6xl"
          />
        </p>
        <p className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-ink-soft">
          {staleSince === null ? <span>valued {asOf}</span> : <StaleFlag since={staleSince} />}
          {unvaluedCount === 0 ? null : (
            <span className="text-flag">
              {unvaluedCount} holding{unvaluedCount === 1 ? '' : 's'} unvalued
            </span>
          )}
        </p>
      </section>

      <section className="grid grid-cols-2 gap-x-6 gap-y-5 sm:flex sm:flex-wrap sm:gap-x-12">
        <Stat label="Day" footnote={dayNote}>
          {day === null ? <Dash /> : <Delta pct={day} />}
        </Stat>
        {liabilities === 0 ? null : (
          <>
            <Stat label="Gross assets">
              <Money amount={grossAssets} currency={baseCurrency} whole={true} />
            </Stat>
            <Stat label="Owed">
              <Money amount={liabilities} currency={baseCurrency} whole={true} owed={true} />
            </Stat>
          </>
        )}
        <Stat
          label="Holdings"
          footnote={`${valuedCount} valued · ${unvaluedCount} unvalued · ${staleCount} stale`}
        >
          <span className="tnum font-mono">{valuedCount + unvaluedCount}</span>
        </Stat>
      </section>

      <AlertInboxCard inbox={inbox} />

      <section className="grid gap-6 lg:grid-cols-2">
        {slices.length === 0 ? (
          <EmptyState title="By category">
            Nothing is valued yet, so there is no split to show. A category appears here as soon as
            one of its holdings can be priced.
          </EmptyState>
        ) : (
          <Card className="p-6 max-sm:p-5">
            <h2 className={KICKER}>By category</h2>
            <div className="mt-4 flex items-center gap-6 max-sm:flex-col max-sm:items-stretch max-sm:gap-5">
              <div className="max-sm:self-center">
                <Donut slices={slices} size={132} />
              </div>
              <div className="min-w-0 flex-1">
                <DonutLegend slices={slices} currency={baseCurrency} />
              </div>
            </div>
            {liabilities > 0 ? (
              <p className="mt-5 border-t border-hairline pt-4 text-xs text-ink-soft">
                The categories are what you own:{' '}
                <Money amount={grossAssets} currency={baseCurrency} /> of gross assets. Net worth is
                that less <Money amount={liabilities} currency={baseCurrency} /> owed, which is
                subtracted rather than drawn.
              </p>
            ) : null}
          </Card>
        )}
        <TrendCard range={range} history={history} baseCurrency={baseCurrency} />
      </section>

      <section>
        <h2 className="mb-3 font-display text-xl font-medium tracking-tightest">
          {rest === null ? 'Holdings' : `Largest ${rows.length} holdings`}
        </h2>
        <Card className="px-4 sm:px-5">
          <Ledger label="Holdings">
            <LedgerHead>
              <Th>Holding</Th>
              <Th collapse="lg">Account</Th>
              <Th align="right" collapse="lg">
                Quantity
              </Th>
              <Th align="right" collapse="lg">
                Price
              </Th>
              <Th align="right">Value</Th>
              <Th align="right" flush={true}>
                Weight
              </Th>
            </LedgerHead>
            <LedgerBody>
              {rows.map((row) => (
                <HoldingRow key={row.id} row={row} baseCurrency={baseCurrency} />
              ))}
              {rest === null ? null : <RestRow rest={rest} baseCurrency={baseCurrency} />}
            </LedgerBody>
          </Ledger>
        </Card>
      </section>

      <div data-print="hide">
        <Card className="flex flex-wrap items-baseline justify-between gap-3 px-5 py-4">
          <p className="text-sm text-ink-soft">Your methodology: the rules you invest by.</p>
          <AccentLink to="/policy">Read it</AccentLink>
        </Card>
      </div>
    </div>
  )
}
