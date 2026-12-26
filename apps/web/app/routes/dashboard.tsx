import {
  currencySplit,
  type DayTotal,
  dailyMovement,
  holdingCount,
  isLiabilityKind,
  oldestOf,
  type ValuationIssue,
} from '@portfolio/shared'
import { Form, Link, useNavigation } from 'react-router'
import { AlertInboxCard } from '../components/alert-inbox'
import { useAmounts } from '../components/amounts'
import { CurrencySplit, Donut, DonutLegend, TrendLine } from '../components/charts'
import { Quantity } from '../components/holdings-ledger'
import { StartYourLedger } from '../components/onboarding'
import { RouteErrorBoundary } from '../components/route-error'
import { FOLDED, Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import { TargetsCard } from '../components/targets-card'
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
  StaleFlag,
  Stat,
} from '../components/ui'
import { acknowledgeEvent, readAlertInbox } from '../lib/alerts.server'
import { connectionQuery, hasConnection } from '../lib/api-keys'
import { categorySlices } from '../lib/categories'
import { listSnapshotsSince } from '../lib/cms-docs.server'
import { type CmsReader, cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { dividendsToRecord } from '../lib/dividends.server'
import {
  counted,
  formatDay,
  formatNumber,
  formatShortDay,
  formatSince,
  formatStamp,
  formatWeight,
  ISSUE_LABELS,
  OWED_WEIGHT,
  type Since,
  startOfDayIn,
} from '../lib/formats'
import {
  HISTORY_RANGE_LABELS,
  HISTORY_RANGES,
  type History,
  type HistoryRange,
  historyOf,
  historyRangeOf,
  rangeStart,
  readFrom,
  type StoredTotal,
} from '../lib/history'
import { lastConfirmedAt } from '../lib/last-confirmed'
import { HELD_DIRECTLY_LABEL, textOf, todayIso } from '../lib/ledger-fields'
import { log } from '../lib/log.server'
import {
  computePortfolio,
  type Portfolio,
  type RefreshResult,
  refreshPrices,
} from '../lib/portfolio.server'
import { requireActiveUser } from '../lib/session.server'
import { type SplitNotice, splitNotices } from '../lib/split-notices'
import type { Route } from './+types/dashboard'

const UNNAMED_ACCOUNT = '—'

/** The dashboard lists the largest holdings; the full ledger lives on /holdings. */
const DASHBOARD_ROWS = 10

interface LedgerRow {
  readonly id: number
  readonly name: string
  readonly account: string
  readonly quantity: number | null
  readonly unitMultiplier: number
  readonly price: { readonly amount: number; readonly currency: string } | null
  readonly currency: string | null
  readonly value: number | null
  readonly owed: boolean
  readonly weight: string
  readonly tradedOn: string | null
  readonly staleSince: Since | null
  readonly reason: string | null
  readonly warning: string | null
}

function reasonOf(issues: readonly ValuationIssue[]): string | null {
  const blocking = issues.filter((issue) => !issue.startsWith('stale-'))
  const spoken = (blocking.length > 0 ? blocking : issues).map((issue) => ISSUE_LABELS[issue])
  return spoken.length === 0 ? null : spoken.join(' · ')
}

function warningOf(issues: readonly ValuationIssue[]): string | null {
  const warnings = issues
    .filter((issue) => !issue.startsWith('stale-'))
    .map((issue) => ISSUE_LABELS[issue])
  return warnings.length === 0 ? null : warnings.join(' · ')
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
  const valuedOn = formatShortDay(asOf, portfolio.timeZone)
  return holdings
    .map((holding) => {
      const manual = holding.valuation === 'manual'
      const tradedOn = formatShortDay(holding.pricedAt, portfolio.timeZone)
      return {
        id: holding.holdingId,
        name: holding.name,
        account: accountLabel(holding.accountId, names),
        quantity: manual ? null : holding.quantity,
        unitMultiplier: holding.unitMultiplier,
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
        staleSince: formatSince(lastConfirmedAt(holding, manualAsOf), portfolio.timeZone),
        reason: holding.value === null ? reasonOf(holding.issues) : null,
        warning: holding.value === null ? null : warningOf(holding.issues),
      }
    })
    .sort(
      (left, right) =>
        Number(left.owed) - Number(right.owed) || (right.value ?? -1) - (left.value ?? -1),
    )
}

/** Why the category split is empty, said from what the ledger actually holds. */
type EmptySplit = 'only-debts' | 'unvalued' | 'zero'

function emptySplitOf(breakdown: Portfolio['breakdown']): EmptySplit {
  const assets = breakdown.holdings.filter((holding) => !isLiabilityKind(holding.kind))
  if (assets.length === 0) {
    return 'only-debts'
  }
  return assets.every((holding) => holding.value === null) ? 'unvalued' : 'zero'
}

const EMPTY_SPLIT: Record<EmptySplit, string> = {
  'only-debts':
    'The ledger holds only what is owed, which is subtracted rather than drawn. The split appears once you record something you own.',
  unvalued:
    'Nothing you own can be valued yet, so there is no split to show. A category appears here as soon as one of its holdings can be priced.',
  zero: 'Everything you own is valued at zero, so there is no split to show.',
}

function dayTile(
  today: DayTotal,
  previousClose: Portfolio['previousClose'],
  timeZone: string,
): { day: number | null; dayNote: string } {
  const { movement, note } = dailyMovement(today, previousClose)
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
    dayNote: `vs. ${formatStamp(movement.since, timeZone) ?? movement.since}`,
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
  history: Pick<History, 'points' | 'changePct'>,
  currency: string,
  hidden: boolean,
): string {
  const from = formatNumber(history.points[0]?.value ?? 0, 0)
  const to = formatNumber(history.points.at(-1)?.value ?? 0, 0)
  const pct = history.changePct
  const change =
    pct === null ? '' : `, ${pct >= 0 ? 'up' : 'down'} ${formatNumber(Math.abs(pct), 1)}%`
  const figures = hidden ? ' amounts hidden' : ` from ${from} to ${to} ${currency}`
  return `Net worth over ${HISTORY_RANGE_LABELS[range].toLowerCase()}:${figures}${change}`
}

const EPOCH = '1970-01-01T00:00:00.000Z'

/**
 * The trend is the one part of the page that may fail on its own: without it the total is still
 * true. A failed holdings, account or rate read still fails the page.
 */
async function readHistory(
  cms: CmsReader,
  since: string | null,
): Promise<readonly StoredTotal[] | null> {
  try {
    return await listSnapshotsSince(cms, since ?? EPOCH)
  } catch (error) {
    log('warn', 'trend history could not be read', { error: String(error) })
    return null
  }
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const params = new URL(request.url).searchParams
  const range = historyRangeOf(params.get('range'))
  const now = new Date()
  // The member's day is at most a day behind UTC's, which this read allows for in any zone. The
  // zone's own start is applied once the settings are in.
  const [portfolio, inbox, stored] = await Promise.all([
    computePortfolio(cms),
    readAlertInbox(cms, now),
    readHistory(cms, readFrom(range, now)),
  ])
  const { breakdown, previousClose, timeZone } = portfolio
  const since = rangeStart(range, new Date(startOfDayIn(now, timeZone)))
  if (breakdown.holdings.length === 0) {
    const connected = hasConnection(await cms.read(connectionQuery(now)).catch(() => null), now)
    return { empty: true as const, connected, accountCount: portfolio.accounts.length, inbox }
  }
  const history = stored === null ? null : historyOf(stored, breakdown.baseCurrency, since)
  const total = breakdown.netWorth
  const asOf = formatStamp(breakdown.asOf, timeZone) ?? 'an unknown time'
  const manualAsOf = new Map(portfolio.holdings.map((row) => [row.id, row.manualValueAsOf]))
  const lastConfirmed = breakdown.holdings.map((holding) => lastConfirmedAt(holding, manualAsOf))
  const rows = toRows(portfolio, manualAsOf)
  const pendingSplits = splitNotices(portfolio.holdings, portfolio.splits, timeZone).filter(
    (split) => !split.applied,
  )

  const dividends = await dividendsToRecord(
    cms,
    portfolio.holdings,
    portfolio,
    todayIso(timeZone),
  ).catch((error: unknown) => {
    log('warn', 'dividends to record could not be read', { error: String(error) })
    return []
  })

  return {
    empty: false as const,
    inbox,
    dividendCount: dividends.length,
    pendingSplits,
    baseCurrency: breakdown.baseCurrency,
    totalValue: total,
    grossAssets: breakdown.grossAssets,
    liabilities: breakdown.totalLiabilities,
    asOf,
    staleSince: formatSince(oldestOf(lastConfirmed), timeZone),
    staleCount: breakdown.staleCount,
    valuedCount: breakdown.valuedCount,
    unvaluedCount: breakdown.unvaluedCount,
    ...dayTile(breakdown, previousClose, timeZone),
    slices: categorySlices(breakdown.byKind),
    targets: portfolio.targets,
    currencies: currencySplit(breakdown.holdings),
    emptySplit: EMPTY_SPLIT[emptySplitOf(breakdown)],
    range,
    history:
      history === null
        ? null
        : {
            ...history,
            from: formatDay(history.points[0]?.date ?? null) ?? '',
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
    return await refreshPrices(env, user.id)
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

function trendNotes(history: NonNullable<Loaded['history']>, baseCurrency: string): string[] {
  const notes: string[] = []
  if (history.missing > 0) {
    notes.push(
      `${history.missing} of ${history.days} days have no stored total and are drawn straight across`,
    )
  }
  if (history.incomplete > 0) {
    notes.push(
      `${history.incomplete} day${history.incomplete === 1 ? ' is' : 's are'} left out because a price or exchange rate was missing, which would read as a loss`,
    )
  }
  if (history.excluded > 0) {
    notes.push(
      `${history.excluded} day${history.excluded === 1 ? ' was' : 's were'} stored in another base currency and ${history.excluded === 1 ? 'is' : 'are'} left out, since comparing ${history.excluded === 1 ? 'it' : 'them'} with ${baseCurrency} would report the currency change as a gain`,
    )
  }
  return notes
}

function TrendBody({
  range,
  history,
  baseCurrency,
}: {
  range: HistoryRange
  history: Loaded['history']
  baseCurrency: string
}) {
  const { hidden } = useAmounts()
  if (history === null) {
    return (
      <p className="max-w-sm text-sm leading-relaxed text-ink-soft">
        The stored daily totals could not be read just now, so there is no line to draw. Net worth
        above is unaffected.
      </p>
    )
  }
  if (history.points.length < 2) {
    return (
      <p className="max-w-sm text-sm leading-relaxed text-ink-soft">
        {range === '30d'
          ? `The trend needs two daily totals in ${baseCurrency}. One is written each night, so a line appears after the second.`
          : `There are not yet two daily totals in ${baseCurrency} in this range.`}
      </p>
    )
  }
  const notes = trendNotes(history, baseCurrency)
  return (
    <>
      <TrendLine
        points={history.points}
        label={trendLabel(range, history, baseCurrency, hidden)}
        className="h-28 w-full"
      />
      <p className="text-xs text-ink-soft">
        since {history.from}
        {history.trimmed > 0 ? ', the first day with a value' : ''}
        {history.changePct === null ? null : (
          <>
            {' · '}
            <Delta pct={history.changePct} />
          </>
        )}
      </p>
      {notes.length === 0 ? null : (
        <p className="text-xs leading-relaxed text-ink-faint">{notes.join('. ')}.</p>
      )}
    </>
  )
}

function TrendCard(props: {
  range: HistoryRange
  history: Loaded['history']
  baseCurrency: string
}) {
  return (
    <Card className="flex flex-col gap-4 p-6 max-sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={KICKER}>Trend</h2>
        <RangeLinks range={props.range} />
      </div>
      <TrendBody {...props} />
      <p className="text-sm" data-print="hide">
        <AccentLink to="/return">See what your investments returned</AccentLink>
      </p>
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
        {row.warning === null ? null : (
          <span className="block text-xs text-flag">{row.warning}</span>
        )}
      </Td>
      <Td collapse="lg">
        <AccountCell account={row.account} />
      </Td>
      <Td align="right" collapse="lg">
        <Quantity quantity={row.quantity} unitMultiplier={row.unitMultiplier} />
      </Td>
      <Td align="right" collapse="lg">
        {row.price === null ? (
          <Dash />
        ) : (
          <span className="inline-flex flex-col items-end gap-0.5">
            <Money market={true} amount={row.price.amount} currency={row.price.currency} />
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
  if (actionData === undefined) {
    return null
  }
  const tone =
    actionData.state === 'failed' ? 'alert' : actionData.state === 'partial' ? 'warn' : 'quiet'
  return <Notice tone={tone}>{actionData.message}</Notice>
}

function PendingSplitsNotice({ splits }: { splits: readonly SplitNotice[] }) {
  if (splits.length === 0) {
    return null
  }
  const [first] = splits
  if (splits.length === 1 && first !== undefined) {
    return (
      <Notice title="Stock split to review" tone="warn">
        {first.symbol} split {first.ratio} on {first.day}. Review {first.name} so your share count
        matches the new price. <AccentLink to="/holdings">Review on Holdings</AccentLink>
      </Notice>
    )
  }
  const symbols = [...new Set(splits.map((split) => split.symbol))].join(', ')
  return (
    <Notice title="Stock splits to review" tone="warn">
      {splits.length} holdings have stock splits to review ({symbols}). Until you adjust or keep
      their quantities, net worth may look off.{' '}
      <AccentLink to="/holdings">Review on Holdings</AccentLink>
    </Notice>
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
    inbox,
    pendingSplits,
    dividendCount,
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
    targets,
    currencies,
    emptySplit,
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

      <ActionNotice actionData={actionData} />

      <PendingSplitsNotice splits={pendingSplits} />
      {dividendCount === 0 ? null : (
        <p className="text-sm" data-print="hide">
          <AccentLink to="/transactions">
            {counted(dividendCount, 'dividend', 'dividends')} to record
          </AccentLink>
        </p>
      )}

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
          <span>valued {asOf}</span>
          {staleSince === null ? null : (
            <StaleFlag
              since={staleSince}
              label={`${holdingCount(staleCount)} out of date, oldest from`}
              title={`Counted at an old price, value or exchange rate. The oldest is from ${staleSince.stamp}.`}
            />
          )}
          {unvaluedCount === 0 ? null : (
            <span className="text-flag">{holdingCount(unvaluedCount)} unvalued</span>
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
          <EmptyState title="By category">{emptySplit}</EmptyState>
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
            {targets === null ? (
              <p className="mt-4 text-sm" data-print="hide">
                <AccentLink to="/targets">Set a target for each category</AccentLink>
              </p>
            ) : null}
            {slices.some(({ key }) => key === 'equities') ? (
              <p className="mt-2 text-sm" data-print="hide">
                <AccentLink to="/exposure">See its sectors and countries</AccentLink>
              </p>
            ) : null}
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
        {targets === null ? null : <TargetsCard rows={targets} currency={baseCurrency} />}
        {currencies.every((share) => share.currency === baseCurrency) ? null : (
          <Card className="p-6 max-sm:p-5 lg:col-span-2">
            <h2 className={KICKER}>By currency</h2>
            <div className="mt-4">
              <CurrencySplit shares={currencies} currency={baseCurrency} />
            </div>
            <p className="mt-4 text-xs text-ink-faint">
              The currency each holding is priced in. A fund priced in one currency can own assets
              in others.
            </p>
          </Card>
        )}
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
