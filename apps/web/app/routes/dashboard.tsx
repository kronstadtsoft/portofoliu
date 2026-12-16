import {
  dailyMovement,
  HOLDING_KIND_LABELS,
  isLiabilityKind,
  oldestOf,
  type ValuationIssue,
  withinRateLimit,
} from '@portfolio/shared'
import { Form, useNavigation } from 'react-router'
import { AlertInboxCard } from '../components/alert-inbox'
import { Donut, DonutLegend, Sparkline } from '../components/charts'
import { StartYourLedger } from '../components/onboarding'
import { RouteErrorBoundary } from '../components/route-error'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import {
  AccentLink,
  Button,
  ButtonLink,
  Card,
  CurrencyChip,
  Dash,
  Delta,
  EmptyState,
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

const TREND_MINIMUM = 2

const UNNAMED_ACCOUNT = '—'

interface LedgerRow {
  readonly id: number
  readonly name: string
  readonly account: string
  readonly quantity: string | null
  readonly price: { readonly amount: number; readonly currency: string } | null
  readonly currency: string | null
  readonly value: number | null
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
  const { holdings, grossAssets } = portfolio.breakdown
  return holdings
    .map((holding) => {
      const manual = holding.valuation === 'manual'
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
        weight: isLiabilityKind(holding.kind)
          ? OWED_WEIGHT
          : formatWeight(holding.value, grossAssets),
        tradedOn: formatShortDay(holding.pricedAt),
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

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const [portfolio, inbox] = await Promise.all([
    computePortfolio(cms),
    readAlertInbox(cms, new Date()),
  ])
  const { breakdown, previousClose, snapshots, excludedSnapshots } = portfolio
  const total = breakdown.netWorth
  const trend = snapshots.map((point) => point.totalValue)
  const first = trend[0] ?? 0
  const last = trend.at(-1) ?? 0
  const asOf = formatStamp(breakdown.asOf) ?? 'an unknown time'
  const manualAsOf = new Map(portfolio.holdings.map((row) => [row.id, row.manualValueAsOf]))
  const lastConfirmed = breakdown.holdings.map((holding) => lastConfirmedAt(holding, manualAsOf))
  const connected =
    breakdown.holdings.length === 0 &&
    hasConnection(await cms.read(CONNECTION_QUERY).catch(() => null))

  return {
    joined: new URL(request.url).searchParams.get('saved') === 'joined',
    connected,
    inbox,
    accountCount: portfolio.accounts.length,
    baseCurrency: breakdown.baseCurrency,
    totalValue: total,
    grossAssets: breakdown.grossAssets,
    liabilities: breakdown.totalLiabilities,
    asOf,
    staleSince: formatSince(oldestOf(lastConfirmed)),
    staleCount: breakdown.staleCount,
    valuedCount: breakdown.valuedCount,
    unvaluedCount: breakdown.unvaluedCount,
    excludedSnapshots,
    ...dayTile(total, previousClose),
    slices: breakdown.byKind
      .filter((category) => !isLiabilityKind(category.kind))
      .map((category) => ({
        label: HOLDING_KIND_LABELS[category.kind],
        value: category.value,
      })),
    trend,
    trendSpan:
      trend.length < TREND_MINIMUM || first === 0
        ? null
        : {
            days: trend.length,
            pct: ((last - first) / first) * 100,
            from: formatDay(snapshots[0]?.date ?? null) ?? '',
          },
    rows: toRows(portfolio, manualAsOf),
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
    <Form method="post">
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

export default function Dashboard({ loaderData, actionData }: Route.ComponentProps) {
  const {
    joined,
    connected,
    inbox,
    accountCount,
    baseCurrency,
    totalValue,
    grossAssets,
    liabilities,
    asOf,
    staleSince,
    staleCount,
    valuedCount,
    unvaluedCount,
    excludedSnapshots,
    day,
    dayNote,
    slices,
    trend,
    trendSpan,
    rows,
  } = loaderData
  const empty = rows.length === 0

  return (
    <div className="space-y-8">
      <PageHeading
        title="Net worth"
        aside={
          <>
            {empty ? null : <ButtonLink to="/holdings/new">Add holding</ButtonLink>}
            <RefreshButton />
          </>
        }
      />

      {joined ? (
        <SavedNotice to="/">
          {JOINED_NOTICE} <AccentLink to="/assistant">{ASSISTANT_TITLE}</AccentLink>
        </SavedNotice>
      ) : null}

      {actionData === undefined || actionData.state === 'ok' ? null : (
        <Notice tone={actionData.state === 'skipped' ? 'quiet' : 'alert'}>
          {actionData.message}
        </Notice>
      )}

      {excludedSnapshots > 0 ? (
        <Notice title="Base currency changed" tone="warn">
          {excludedSnapshots} earlier daily total{excludedSnapshots === 1 ? ' was' : 's were'}{' '}
          written in a different base currency and {excludedSnapshots === 1 ? 'is' : 'are'} left out
          of the day move and the thirty-day line. Comparing them against {baseCurrency} would
          report the currency change as a gain.
        </Notice>
      ) : null}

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
              <Money amount={liabilities} currency={baseCurrency} whole={true} />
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

      <Card className="flex flex-wrap items-baseline justify-between gap-3 px-5 py-4">
        <p className="text-sm text-ink-soft">
          Your methodology — the rules every one of these holdings was bought under.
        </p>
        <AccentLink to="/policy">Read it</AccentLink>
      </Card>

      {empty ? (
        <StartYourLedger hasAccounts={accountCount > 0} connected={connected} />
      ) : (
        <>
          <section className="grid gap-6 lg:grid-cols-2">
            {slices.length === 0 ? (
              <EmptyState title="By category">
                Nothing is valued yet, so there is no split to show. A category appears here as soon
                as one of its holdings can be priced.
              </EmptyState>
            ) : (
              <Card className="p-6 max-sm:p-5">
                <div className="flex items-center gap-8 max-sm:flex-col max-sm:gap-5">
                  <Donut slices={slices} size={148} />
                  <div className="w-full flex-1">
                    <DonutLegend slices={slices} />
                  </div>
                </div>
                {liabilities > 0 ? (
                  <p className="mt-5 border-t border-hairline pt-4 text-xs text-ink-soft">
                    The slices are what you own —{' '}
                    <Money amount={grossAssets} currency={baseCurrency} /> of gross assets. Net
                    worth is that less <Money amount={liabilities} currency={baseCurrency} /> owed,
                    which is subtracted rather than sliced.
                  </p>
                ) : null}
              </Card>
            )}
            {trendSpan === null ? (
              <EmptyState title="Thirty days">
                The trend needs two daily totals in {baseCurrency}. One is written each night, so
                the line appears after tomorrow's run.
              </EmptyState>
            ) : (
              <Card className="flex flex-col justify-between gap-4 p-6">
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-ink-faint">
                  {trendSpan.days} days
                </p>
                <Sparkline points={trend} />
                <p className="text-xs text-ink-soft">
                  since {trendSpan.from} · <Delta pct={trendSpan.pct} />
                </p>
              </Card>
            )}
          </section>

          <section>
            <h2 className="mb-3 font-display text-xl font-medium tracking-tightest">Holdings</h2>
            <Card className="px-4 sm:px-5">
              <Ledger label="Holdings">
                <LedgerHead>
                  <Th>Holding</Th>
                  <Th collapse={true}>Account</Th>
                  <Th align="right" collapse={true}>
                    Quantity
                  </Th>
                  <Th align="right" collapse={true}>
                    Price
                  </Th>
                  <Th align="right">Value</Th>
                  <Th align="right">Weight</Th>
                </LedgerHead>
                <LedgerBody>
                  {rows.map((row) => (
                    <Row key={row.id}>
                      <Td>
                        <span className="flex flex-wrap items-center gap-1.5">
                          {row.name}
                          {row.currency === null ? null : <CurrencyChip code={row.currency} />}
                        </span>
                        <span className="mt-0.5 block text-xs text-ink-faint sm:hidden">
                          {row.account}
                        </span>
                        {row.staleSince === null ? null : <StaleFlag since={row.staleSince} />}
                        {row.reason === null ? null : (
                          <span className="block text-xs text-flag">Unvalued — {row.reason}</span>
                        )}
                      </Td>
                      <Td collapse={true}>{row.account}</Td>
                      <Td align="right" collapse={true}>
                        <QuantityCell quantity={row.quantity} />
                      </Td>
                      <Td align="right" collapse={true}>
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
                          <Money amount={row.value} currency={baseCurrency} />
                        )}
                      </Td>
                      <Td align="right">
                        <span className="tnum font-mono text-ink-soft">{row.weight}</span>
                      </Td>
                    </Row>
                  ))}
                </LedgerBody>
              </Ledger>
            </Card>
          </section>
        </>
      )}
    </div>
  )
}
