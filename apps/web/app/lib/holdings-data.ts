import {
  ACCOUNT_TYPE_LABELS,
  type AccountType,
  HOLDING_KIND_LABELS,
  type HoldingKind,
  type HoldingValuation,
  isLiabilityKind,
} from '@portfolio/shared'
import type { HoldingGroupView, HoldingRowView } from '../components/holdings-ledger'
import type { AccountDoc, HoldingDoc } from './cms-docs.server'
import { formatDay, formatSince, formatStamp, ISSUE_LABELS, type Since } from './formats'
import { HELD_DIRECTLY_LABEL } from './ledger-fields'
import type { Portfolio } from './portfolio.server'

export type GroupMode = 'account' | 'category'

export function groupModeOf(raw: string | null): GroupMode {
  return raw === 'category' ? 'category' : 'account'
}

interface HoldingParsed {
  readonly row: HoldingRowView
  readonly account: AccountDoc | null
  readonly kind: HoldingKind
  readonly closed: boolean
}

function flagsFor(valuation: HoldingValuation | undefined, staleSince: Since | null): string[] {
  if (valuation === undefined) {
    return []
  }
  const flags = valuation.value === null ? ['Not valued'] : []
  for (const issue of valuation.issues) {
    if (issue !== 'stale-price' || staleSince === null) {
      flags.push(ISSUE_LABELS[issue])
    }
  }
  return flags
}

function toRow(
  holding: HoldingDoc,
  valuation: HoldingValuation | undefined,
  manual: boolean,
  owed: boolean,
): HoldingRowView {
  const staleSince =
    valuation?.issues.includes('stale-price') === true
      ? formatSince(valuation.priceCheckedAt)
      : null
  const cost = holding.costBasis
  return {
    id: holding.id,
    name: holding.name,
    symbol: holding.symbol,
    currency: valuation?.nativeCurrency ?? holding.manualValue?.currency ?? null,
    quantity: manual ? null : holding.quantity,
    unitMultiplier: holding.unitMultiplier ?? 1,
    value: valuation?.value ?? null,
    owed,
    cost:
      cost === null || cost.currency === null
        ? null
        : { amount: cost.amount, currency: cost.currency },
    staleSince,
    flags: flagsFor(valuation, staleSince),
    closedOn: formatDay(holding.closedAt),
  }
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

export function shapeHoldings(portfolio: Portfolio, mode: GroupMode) {
  const { breakdown, holdings, accounts } = portfolio
  const byId = new Map(accounts.map((account) => [account.id, account]))
  const valuations = new Map(breakdown.holdings.map((entry) => [entry.holdingId, entry]))

  const parsed = holdings.map((holding): HoldingParsed => {
    const valuation = valuations.get(holding.id)
    const { accountId } = holding
    return {
      account: accountId === null ? null : (byId.get(accountId) ?? null),
      kind: holding.kind,
      closed: holding.closedAt !== null,
      row: toRow(holding, valuation, holding.valuation === 'manual', isLiabilityKind(holding.kind)),
    }
  })

  const inArchive = (holding: HoldingParsed): boolean => holding.account?.archived === true
  const open = parsed.filter((holding) => !holding.closed && !inArchive(holding))
  const archived = parsed.filter((holding) => !holding.closed && inArchive(holding))
  const closed = parsed.filter((holding) => holding.closed)
  const archivedGroups = groupBy(archived, mode)

  return {
    mode,
    baseCurrency: breakdown.baseCurrency,
    valuedAt: formatStamp(breakdown.asOf),
    lastSnapshot: formatDay(portfolio.snapshots.at(-1)?.date ?? null),
    holdingCount: parsed.length,
    showCost: parsed.some((holding) => holding.row.cost !== null),
    total: breakdown.netWorth,
    archivedTotal: archivedGroups.reduce((sum, group) => sum + group.subtotal, 0),
    groups: groupBy(open, mode),
    archivedGroups,
    archivedCount: archived.length,
    closedGroups: groupBy(closed, mode),
    closedCount: closed.length,
  }
}
