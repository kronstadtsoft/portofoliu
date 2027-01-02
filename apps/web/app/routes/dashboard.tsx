import {
  currencySplit,
  type DailyMovement,
  type DayTotal,
  dailyMovement,
  isLiabilityKind,
  type NoMovement,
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
  ChoiceLinks,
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
  toneFor,
} from '../components/ui'
import { counted, phrase, rich, said, t } from '../i18n/text'
import { acknowledgeEvent, readAlertInbox } from '../lib/alerts.server'
import { connectionQuery, hasConnection } from '../lib/api-keys'
import { categorySlices } from '../lib/categories'
import { listSnapshotsSince } from '../lib/cms-docs.server'
import { type CmsReader, cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { dividendsIfRead } from '../lib/dividends.server'
import {
  formatDay,
  formatNumber,
  formatShortDay,
  formatSince,
  formatStamp,
  formatWeight,
  holdingCount,
  ISSUE_LABELS,
  OWED_WEIGHT,
  rounded,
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
import { HELD_DIRECTLY_LABEL, textOf } from '../lib/ledger-fields'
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
  const spoken = (blocking.length > 0 ? blocking : issues).map((issue) => said(ISSUE_LABELS[issue]))
  return spoken.length === 0 ? null : spoken.join(' · ')
}

function warningOf(issues: readonly ValuationIssue[]): string | null {
  const warnings = issues
    .filter((issue) => !issue.startsWith('stale-'))
    .map((issue) => said(ISSUE_LABELS[issue]))
  return warnings.length === 0 ? null : warnings.join(' · ')
}

function accountLabel(accountId: number | null, names: ReadonlyMap<number, string>): string {
  if (accountId === null) {
    return said(HELD_DIRECTLY_LABEL)
  }
  return names.get(accountId) ?? said(UNNAMED_ACCOUNT)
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
          ? said(OWED_WEIGHT)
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
  'only-debts': phrase(
    'The ledger holds only what is owed, which is subtracted rather than drawn. The split appears once you record something you own.',
  ),
  unvalued: phrase(
    'Nothing you own can be valued yet, so there is no split to show. A category appears here as soon as one of its holdings can be priced.',
  ),
  zero: phrase('Everything you own is valued at zero, so there is no split to show.'),
}

const NO_MOVE: Record<NoMovement, string> = {
  'no-earlier-day': phrase('no stored valuation from an earlier day to compare against yet'),
  undated: phrase('the stored valuation from the earlier day has no time on record'),
  'price-gap': phrase(
    'a price or exchange rate was missing on one of the two days, so the totals cannot be compared',
  ),
}

function dayTile(
  today: DayTotal,
  previousClose: Portfolio['previousClose'],
  timeZone: string,
): { day: Pick<DailyMovement, 'change' | 'changePct'> | null; dayNote: string } {
  const { movement, reason } = dailyMovement(today, previousClose)
  if (movement === null) {
    return { day: null, dayNote: said(NO_MOVE[reason]) }
  }
  return {
    day: { change: movement.change, changePct: movement.changePct },
    dayNote: t('vs. {stamp}', { stamp: formatStamp(movement.since, timeZone) ?? movement.since }),
  }
}

function DayChange({
  change,
  changePct,
  currency,
}: Pick<DailyMovement, 'change' | 'changePct'> & { currency: string }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <span className={toneFor(change, 0)}>
        {rounded(change, 0) > 0 ? '+' : ''}
        <Money amount={change} currency={currency} whole={true} />
      </span>
      {changePct === null ? null : <Delta pct={changePct} />}
    </span>
  )
}

export function meta() {
  return [{ title: t('Net worth — Portofoliu') }]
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
  return [
    t('Net worth, {range}', { range: said(HISTORY_RANGE_LABELS[range]) }),
    hidden ? t('amounts hidden') : t('from {from} to {to} {currency}', { from, to, currency }),
    ...(pct === null
      ? []
      : [t(pct >= 0 ? 'up {pct}%' : 'down {pct}%', { pct: formatNumber(Math.abs(pct), 1) })]),
  ].join(', ')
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
  const asOf = formatStamp(breakdown.asOf, timeZone) ?? t('an unknown time')
  const manualAsOf = new Map(portfolio.holdings.map((row) => [row.id, row.manualValueAsOf]))
  const lastConfirmed = breakdown.holdings.map((holding) => lastConfirmedAt(holding, manualAsOf))
  const rows = toRows(portfolio, manualAsOf)
  const pendingSplits = splitNotices(portfolio.holdings, portfolio.splits, timeZone).filter(
    (split) => !split.applied,
  )

  const dividends = await dividendsIfRead(cms, portfolio)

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
    refused === null
      ? { state: 'ok', message: t('Cleared.') }
      : { state: 'failed', message: refused }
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
        {busy ? t('Refreshing…') : t('Refresh prices')}
      </Button>
    </Form>
  )
}

function RangeLinks({ range }: { range: HistoryRange }) {
  return (
    <ChoiceLinks
      label={t('Trend range')}
      choices={HISTORY_RANGES.map((option) => ({
        key: option,
        name: said(HISTORY_RANGE_LABELS[option]),
        to: option === '30d' ? '/' : `/?range=${option}`,
      }))}
      chosen={range}
    />
  )
}

type Loaded = Extract<Route.ComponentProps['loaderData'], { empty: false }>

function trendNotes(history: NonNullable<Loaded['history']>, baseCurrency: string): string[] {
  const notes: string[] = []
  if (history.missing > 0) {
    notes.push(
      t('{missing} of {days} days have no stored total and are drawn straight across', {
        missing: history.missing,
        days: history.days,
      }),
    )
  }
  if (history.incomplete > 0) {
    notes.push(
      t(
        '{count} left out because a price or exchange rate was missing, which would read as a loss',
        { count: counted(history.incomplete, 'day is', 'days are') },
      ),
    )
  }
  if (history.excluded > 0) {
    notes.push(
      t(
        '{count} stored in another base currency and left out, since a comparison with {baseCurrency} would report the currency change as a gain',
        { count: counted(history.excluded, 'day was', 'days were'), baseCurrency },
      ),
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
        {t(
          'The stored daily totals could not be read just now, so there is no line to draw. Net worth above is unaffected.',
        )}
      </p>
    )
  }
  if (history.points.length < 2) {
    return (
      <p className="max-w-sm text-sm leading-relaxed text-ink-soft">
        {range === '30d'
          ? t(
              'The trend needs two daily totals in {baseCurrency}. One is written each night, so a line appears after the second.',
              { baseCurrency },
            )
          : t('There are not yet two daily totals in {baseCurrency} in this range.', {
              baseCurrency,
            })}
      </p>
    )
  }
  const notes = trendNotes(history, baseCurrency)
  return (
    <>
      <TrendLine
        key={range}
        points={history.points}
        label={trendLabel(range, history, baseCurrency, hidden)}
        currency={baseCurrency}
        className="h-28 w-full"
      />
      <p className="text-xs text-ink-soft">
        {rich(
          history.trimmed > 0
            ? 'since {from}, the first day with a value{change}'
            : 'since {from}{change}',
          {
            from: history.from,
            change:
              history.changePct === null ? null : (
                <>
                  {' · '}
                  <Delta pct={history.changePct} />
                </>
              ),
          },
        )}
      </p>
      {notes.length === 0 ? null : (
        <p className="text-xs leading-relaxed text-ink-faint">{notes.join('. ')}.</p>
      )}
    </>
  )
}

function TrendCard({
  alertsLinked,
  ...props
}: {
  range: HistoryRange
  history: Loaded['history']
  baseCurrency: string
  /** The card of new alerts above already has the link. */
  alertsLinked: boolean
}) {
  return (
    <Card className="flex flex-col gap-4 p-6 max-sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={KICKER}>{t('Trend')}</h2>
        <RangeLinks range={props.range} />
      </div>
      <TrendBody {...props} />
      <p className="flex flex-wrap gap-x-5 gap-y-2 text-sm" data-print="hide">
        <AccentLink to="/summary">{t('See what changed this week')}</AccentLink>
        <AccentLink to="/return">{t('See what your investments returned')}</AccentLink>
        {alertsLinked ? null : <AccentLink to="/alerts">{t('See all your alerts')}</AccentLink>}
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
          <span className="block text-xs text-flag">
            {t('Unvalued: {reason}', { reason: row.reason })}
          </span>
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
              <span className="text-xs text-ink-faint">
                {t('traded {tradedOn}', { tradedOn: row.tradedOn })}
              </span>
            )}
          </span>
        )}
      </Td>
      <Td align="right">
        {row.value === null ? (
          <span className="text-flag">{t('unvalued')}</span>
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
          {counted(rest.count, 'more holding', 'more holdings')}
        </Link>
        {rest.unvalued === 0 ? null : (
          <span className="ml-2 text-xs text-flag">
            {t('{unvalued} unvalued', { unvalued: rest.unvalued })}
          </span>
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
  return <Notice tone={tone}>{said(actionData.message)}</Notice>
}

function PendingSplitsNotice({ splits }: { splits: readonly SplitNotice[] }) {
  if (splits.length === 0) {
    return null
  }
  const [first] = splits
  if (splits.length === 1 && first !== undefined) {
    return (
      <Notice title={t('Stock split to review')} tone="warn">
        {rich(
          '{symbol} split {ratio} on {day}. Review {name} so your share count matches the new price. <a>Review on Holdings</a>',
          {
            symbol: first.symbol,
            ratio: first.ratio,
            day: first.day,
            name: first.name,
            a: (inner) => <AccentLink to="/holdings">{inner}</AccentLink>,
          },
        )}
      </Notice>
    )
  }
  const symbols = [...new Set(splits.map((split) => split.symbol))].join(', ')
  return (
    <Notice title={t('Stock splits to review')} tone="warn">
      {rich(
        '{length} holdings have stock splits to review ({symbols}). Until you adjust or keep their quantities, net worth may look off. <a>Review on Holdings</a>',
        {
          length: splits.length,
          symbols,
          a: (inner) => <AccentLink to="/holdings">{inner}</AccentLink>,
        },
      )}
    </Notice>
  )
}

export default function Dashboard({ loaderData, actionData }: Route.ComponentProps) {
  if (loaderData.empty) {
    return (
      <div className="space-y-8">
        <PageHeading title={t('Net worth')} />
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
        title={t('Net worth')}
        aside={
          <>
            <ButtonLink to="/holdings/new">{t('Add holding')}</ButtonLink>
            <RefreshButton />
          </>
        }
      />

      <ActionNotice actionData={actionData} />

      <PendingSplitsNotice splits={pendingSplits} />
      {dividendCount === 0 ? null : (
        <p className="text-sm" data-print="hide">
          <AccentLink to="/transactions">
            {t('{count} to record', { count: counted(dividendCount, 'dividend', 'dividends') })}
          </AccentLink>
        </p>
      )}

      <section aria-label={t('Net worth')}>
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
          <span>{t('valued {asOf}', { asOf })}</span>
          {staleSince === null ? null : (
            <StaleFlag
              since={staleSince}
              label={t('{holdingCount} out of date, oldest from', {
                holdingCount: holdingCount(staleCount),
              })}
              title={t(
                'Counted at an old price, value or exchange rate. The oldest is from {stamp}.',
                { stamp: staleSince.stamp },
              )}
            />
          )}
          {unvaluedCount === 0 ? null : (
            <span className="text-flag">
              {t('{holdingCount} unvalued', { holdingCount: holdingCount(unvaluedCount) })}
            </span>
          )}
        </p>
      </section>

      <section className="grid grid-cols-2 gap-x-6 gap-y-5 sm:flex sm:flex-wrap sm:gap-x-12">
        <Stat label={t('Day')} footnote={dayNote}>
          {day === null ? <Dash /> : <DayChange {...day} currency={baseCurrency} />}
        </Stat>
        {liabilities === 0 ? null : (
          <>
            <Stat label={t('Gross assets')}>
              <Money amount={grossAssets} currency={baseCurrency} whole={true} />
            </Stat>
            <Stat label={t('Owed')}>
              <Money amount={liabilities} currency={baseCurrency} whole={true} owed={true} />
            </Stat>
          </>
        )}
        <Stat
          label={t('Holdings')}
          footnote={t('{valuedCount} valued · {unvaluedCount} unvalued · {staleCount} stale', {
            valuedCount,
            unvaluedCount,
            staleCount,
          })}
        >
          <span className="tnum font-mono">{valuedCount + unvaluedCount}</span>
        </Stat>
      </section>

      <AlertInboxCard inbox={inbox} />

      <section className="grid gap-6 lg:grid-cols-2">
        {slices.length === 0 ? (
          <EmptyState title={t('By category')}>{said(emptySplit)}</EmptyState>
        ) : (
          <Card className="p-6 max-sm:p-5">
            <h2 className={KICKER}>{t('By category')}</h2>
            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-5 max-sm:flex-col max-sm:items-stretch">
              <div className="max-sm:self-center">
                <Donut slices={slices} size={132} />
              </div>
              <div className="flex-1 sm:min-w-64">
                <DonutLegend slices={slices} currency={baseCurrency} />
              </div>
            </div>
            {targets === null ? (
              <p className="mt-4 text-sm" data-print="hide">
                <AccentLink to="/targets">{t('Set a target for each category')}</AccentLink>
              </p>
            ) : null}
            {slices.some(({ key }) => key === 'equities') ? (
              <p className="mt-2 text-sm" data-print="hide">
                <AccentLink to="/exposure">{t('See its sectors and countries')}</AccentLink>
              </p>
            ) : null}
            {liabilities > 0 ? (
              <p className="mt-5 border-t border-hairline pt-4 text-xs text-ink-soft">
                {rich(
                  'The categories are what you own: {money} of gross assets. Net worth is that less {money2} owed, which is subtracted rather than drawn.',
                  {
                    money: <Money amount={grossAssets} currency={baseCurrency} />,
                    money2: <Money amount={liabilities} currency={baseCurrency} />,
                  },
                )}
              </p>
            ) : null}
          </Card>
        )}
        <TrendCard
          range={range}
          history={history}
          baseCurrency={baseCurrency}
          alertsLinked={!inbox.unavailable && inbox.rows.length > 0}
        />
        {targets === null ? null : <TargetsCard rows={targets} currency={baseCurrency} />}
        {currencies.every((share) => share.currency === baseCurrency) ? null : (
          <Card className="p-6 max-sm:p-5 lg:col-span-2">
            <h2 className={KICKER}>{t('By currency')}</h2>
            <div className="mt-4">
              <CurrencySplit shares={currencies} currency={baseCurrency} />
            </div>
            <p className="mt-4 text-xs text-ink-faint">
              {t(
                'The currency each holding is priced in. A fund priced in one currency can own assets in others.',
              )}
            </p>
          </Card>
        )}
      </section>

      <section>
        <h2 className="mb-3 font-display text-xl font-medium tracking-tightest">
          {rest === null ? t('Holdings') : t('Largest {length} holdings', { length: rows.length })}
        </h2>
        <Card className="px-4 sm:px-5">
          <Ledger label={t('Holdings')}>
            <LedgerHead>
              <Th>{t('Holding')}</Th>
              <Th collapse="lg">{t('Account')}</Th>
              <Th align="right" collapse="lg">
                {t('Quantity')}
              </Th>
              <Th align="right" collapse="lg">
                {t('Price')}
              </Th>
              <Th align="right">{t('Value')}</Th>
              <Th align="right" flush={true}>
                {t('Weight')}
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
          <p className="text-sm text-ink-soft">{t('Your methodology: the rules you invest by.')}</p>
          <AccentLink to="/policy">{t('Read it')}</AccentLink>
        </Card>
      </div>
    </div>
  )
}
