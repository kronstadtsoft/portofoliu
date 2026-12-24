import {
  ACCOUNT_TYPE_LABELS,
  type AccountType,
  type GainInBase,
  gainOnCost,
  HOLDING_KIND_LABELS,
  type HoldingKind,
  type HoldingValuation,
  isLiabilityKind,
} from '@portfolio/shared'
import type { HoldingGroupView, HoldingRowView, StaleDetail } from '../components/holdings-ledger'
import type { AccountDoc, HoldingDoc } from './cms-docs.server'
import { formatDay, formatSince, formatStamp, ISSUE_LABELS } from './formats'
import { lastConfirmedAt } from './last-confirmed'
import { HELD_DIRECTLY_LABEL } from './ledger-fields'
import type { Portfolio } from './portfolio.server'

export type GroupMode = 'account' | 'category'

export function groupModeOf(raw: string | null): GroupMode {
  return raw === 'category' ? 'category' : 'account'
}

interface HoldingParsed {
  readonly row: HoldingRowView
  readonly gainInBase: GainInBase | null
  readonly account: AccountDoc | null
  readonly kind: HoldingKind
  readonly closed: boolean
}

function staleDetailsFor(
  holding: HoldingDoc,
  valuation: HoldingValuation | undefined,
  timeZone: string,
): readonly StaleDetail[] {
  if (valuation === undefined) {
    return []
  }
  const details: StaleDetail[] = []
  if (valuation.issues.includes('stale-price')) {
    const since = formatSince(valuation.priceCheckedAt, timeZone)
    if (since !== null) {
      details.push({ kind: 'price', since })
    }
  }
  if (valuation.issues.includes('stale-fx')) {
    const since = formatSince(valuation.fxBasis?.checkedAt ?? null, timeZone)
    if (since !== null) {
      details.push({ kind: 'fx', since })
    }
  }
  if (valuation.issues.includes('stale-manual-value')) {
    const day = formatDay(holding.manualValueAsOf)
    if (day !== null) {
      details.push({ kind: 'manual', since: { stamp: day, day } })
    }
  }
  return details
}

const STALE_ISSUE_KINDS = {
  'stale-price': 'price',
  'stale-fx': 'fx',
  'stale-manual-value': 'manual',
} as const

function flagsFor(
  valuation: HoldingValuation | undefined,
  staleDetails: readonly StaleDetail[],
): string[] {
  if (valuation === undefined) {
    return []
  }
  const explained = new Set(staleDetails.map((detail) => detail.kind))
  const flags = valuation.value === null ? ['Not valued'] : []
  for (const issue of valuation.issues) {
    const staleKind = STALE_ISSUE_KINDS[issue as keyof typeof STALE_ISSUE_KINDS]
    if (staleKind === undefined || !explained.has(staleKind)) {
      flags.push(ISSUE_LABELS[issue])
    }
  }
  return flags
}

function toRow(
  holding: HoldingDoc,
  valuation: HoldingValuation | undefined,
  manualAsOf: ReadonlyMap<number, string | null>,
  manual: boolean,
  owed: boolean,
  baseCurrency: string,
  timeZone: string,
): { row: HoldingRowView; gainInBase: GainInBase | null } {
  const staleSince =
    valuation === undefined ? null : formatSince(lastConfirmedAt(valuation, manualAsOf), timeZone)
  const staleDetails = staleDetailsFor(holding, valuation, timeZone)
  const cost = holding.costBasis
  const known =
    cost === null || cost.currency === null
      ? null
      : { amount: cost.amount, currency: cost.currency }
  const gain = known === null || owed ? null : gainOnCost(known, valuation, baseCurrency)
  const row: HoldingRowView = {
    id: holding.id,
    name: holding.name,
    symbol: holding.symbol,
    currency: valuation?.nativeCurrency ?? holding.manualValue?.currency ?? null,
    quantity: manual ? null : holding.quantity,
    unitMultiplier: holding.unitMultiplier ?? 1,
    value: valuation?.value ?? null,
    owed,
    cost: known,
    gain: gain === null ? null : gain.view,
    staleSince,
    staleDetails,
    flags: flagsFor(valuation, staleDetails),
    closedOn: formatDay(holding.closedAt),
  }
  return { row, gainInBase: gain === null ? null : gain.base }
}

function accountMeta(account: AccountDoc): string[] {
  const parts: string[] = []
  if (account.institution !== null) {
    parts.push(account.institution)
  }
  const label = ACCOUNT_TYPE_LABELS[account.type as AccountType]
  if (label !== undefined) {
    parts.push(label)
  }
  if (account.archived) {
    parts.push('Archived')
  }
  return parts
}

const DIRECT_KEY = 'account:direct'

function bucketOf(holding: HoldingParsed, mode: GroupMode): { key: string; title: string } {
  if (mode === 'category') {
    return { key: `kind:${holding.kind}`, title: HOLDING_KIND_LABELS[holding.kind] }
  }
  const { account } = holding
  return account === null
    ? { key: DIRECT_KEY, title: HELD_DIRECTLY_LABEL }
    : { key: `account:${account.id}`, title: account.name }
}

interface Bucket {
  readonly key: string
  readonly title: string
  readonly meta: readonly string[]
  readonly rows: HoldingRowView[]
}

function totalOf(rows: readonly HoldingRowView[], owed: boolean): number {
  return rows.reduce((sum, row) => (row.owed === owed ? sum + (row.value ?? 0) : sum), 0)
}

const byValueDescending = (left: HoldingRowView, right: HoldingRowView): number =>
  (right.value ?? -1) - (left.value ?? -1)

function ordered(rows: readonly HoldingRowView[]): HoldingRowView[] {
  return [
    ...rows.filter((row) => !row.owed).sort(byValueDescending),
    ...rows.filter((row) => row.owed).sort(byValueDescending),
  ]
}

function groupBy(holdings: readonly HoldingParsed[], mode: GroupMode): HoldingGroupView[] {
  const buckets = new Map<string, Bucket>()
  for (const holding of holdings) {
    const { key, title } = bucketOf(holding, mode)
    const existing = buckets.get(key)
    if (existing === undefined) {
      const { account } = holding
      const meta = mode === 'account' && account !== null ? accountMeta(account) : []
      buckets.set(key, { key, title, meta, rows: [holding.row] })
    } else {
      existing.rows.push(holding.row)
    }
  }
  return [...buckets.values()]
    .map((bucket) => {
      const gross = totalOf(bucket.rows, false)
      const owed = totalOf(bucket.rows, true)
      return {
        key: bucket.key,
        title: bucket.title,
        meta:
          mode === 'category'
            ? [`${bucket.rows.length} holding${bucket.rows.length === 1 ? '' : 's'}`]
            : bucket.meta,
        subtotal: gross - owed,
        gross,
        owed,
        unvaluedCount: bucket.rows.filter((row) => row.value === null).length,
        rows: ordered(bucket.rows),
      }
    })
    .sort(
      (left, right) =>
        Number(left.key === DIRECT_KEY) - Number(right.key === DIRECT_KEY) ||
        right.subtotal - left.subtotal,
    )
}

export interface GainTotal {
  readonly amount: number
  readonly pct: number | null
  readonly covered: number
  readonly of: number
}

function totalGain(held: readonly HoldingParsed[]): GainTotal | null {
  const counted = held.flatMap((holding) =>
    holding.gainInBase === null ? [] : [holding.gainInBase],
  )
  if (counted.length === 0) {
    return null
  }
  const gain = counted.reduce((sum, entry) => sum + entry.gain, 0)
  const cost = counted.reduce((sum, entry) => sum + entry.cost, 0)
  return {
    amount: gain,
    pct: cost > 0 ? (gain / cost) * 100 : null,
    covered: counted.length,
    of: held.length,
  }
}

export function shapeHoldings(portfolio: Portfolio, mode: GroupMode) {
  const { breakdown, holdings, accounts } = portfolio
  const byId = new Map(accounts.map((account) => [account.id, account]))
  const valuations = new Map(breakdown.holdings.map((entry) => [entry.holdingId, entry]))
  const manualAsOf = new Map(holdings.map((row) => [row.id, row.manualValueAsOf]))

  const parsed = holdings.map((holding): HoldingParsed => {
    const valuation = valuations.get(holding.id)
    const { accountId } = holding
    const owed = isLiabilityKind(holding.kind)
    return {
      account: accountId === null ? null : (byId.get(accountId) ?? null),
      kind: holding.kind,
      closed: holding.closedAt !== null,
      ...toRow(
        holding,
        valuation,
        manualAsOf,
        holding.valuation === 'manual',
        owed,
        breakdown.baseCurrency,
        portfolio.timeZone,
      ),
    }
  })

  const inArchive = (holding: HoldingParsed): boolean => holding.account?.archived === true
  const open = parsed.filter((holding) => !holding.closed && !inArchive(holding))
  const archived = parsed.filter((holding) => !holding.closed && inArchive(holding))
  const closed = parsed.filter((holding) => holding.closed)
  const archivedGroups = groupBy(archived, mode)
  const held = [...open, ...archived].filter((holding) => !holding.row.owed)

  return {
    mode,
    baseCurrency: breakdown.baseCurrency,
    valuedAt: formatStamp(breakdown.asOf, portfolio.timeZone),
    lastSnapshot: formatDay(portfolio.snapshots.at(-1)?.date ?? null),
    holdingCount: parsed.length,
    showCost: parsed.some((holding) => holding.row.cost !== null),
    gain: totalGain(held),
    total: breakdown.netWorth,
    owned: breakdown.grossAssets,
    archivedTotal: archivedGroups.reduce((sum, group) => sum + group.subtotal, 0),
    groups: groupBy(open, mode),
    archivedGroups,
    archivedCount: archived.length,
    closedGroups: groupBy(closed, mode),
    closedCount: closed.length,
  }
}
