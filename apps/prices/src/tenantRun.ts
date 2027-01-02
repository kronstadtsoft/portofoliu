import {
  type CurrencyCode,
  computeNetWorth,
  describeError,
  type NetWorthFxRate,
  type NetWorthPrice,
} from '@portfolio/shared'
import type { TenantCursors } from './alertCursor'
import type { PendingFiring } from './alertRetry'
import { evaluateAlerts, pruneAcknowledgedEvents, type SubjectSource } from './alertsEval'
import type { CmsClient } from './cms'
import type { AlertDoc } from './cmsAlerts'
import type { FetchLogInput } from './cmsInputs'
import type { HoldingDoc, PriceDoc, ResearchDoc, UserSettingsDoc } from './cmsTypes'
import { reportDrift } from './drift'
import { symbolsToPrice, symbolsWatched, toNetWorthHolding } from './mapping'
import { type SnapshotAction, upsertSnapshot } from './snapshot'
import { sendSummary } from './summaryMail'

interface TenantWork {
  readonly settings: UserSettingsDoc
  readonly holdings: readonly HoldingDoc[]
  readonly research: readonly ResearchDoc[]
  readonly alerts: readonly AlertDoc[]
  readonly heldSymbols: readonly string[]
  readonly watchedSymbols: readonly string[]
  readonly priceable: boolean
  readonly researchReadable?: boolean
  readonly alertsReadable?: boolean
  readonly errors: readonly string[]
}

interface SharedPrices {
  readonly prices: readonly NetWorthPrice[]
  readonly fresh: ReadonlyMap<string, NetWorthPrice>
  readonly splits?: ReadonlyMap<string, string>
  readonly previous: ReadonlyMap<string, PriceDoc>
  readonly closes: ReadonlyMap<string, PriceDoc>
  readonly closesReadable?: boolean
  readonly unresolved: ReadonlySet<string>
  readonly neverResolved: ReadonlySet<string>
  readonly fxRates: readonly NetWorthFxRate[]
  readonly startedAt: Date
  readonly snapshotDate: string
  /**
   * Whether the schedule started this run. Only then does a summary go out: a member who presses
   * Refresh at the same moment would get it twice.
   */
  readonly scheduled?: boolean
}

interface TenantSummary {
  readonly owner: number
  readonly baseCurrency: CurrencyCode
  readonly heldSymbols: readonly string[]
  readonly watchedSymbols: readonly string[]
  readonly quotesFailed: number
  readonly symbolsNeverResolved: number
  readonly watchedFailed: number
  readonly totalValue: number
  readonly stale: boolean
  readonly staleCount: number
  readonly unvaluedCount: number
  readonly snapshotAction: SnapshotAction
  readonly alertsEvaluated: number
  readonly alertsFired: number
  readonly alertsMailed: boolean
  readonly alertsPushed: number
  readonly errors: readonly string[]
}

interface TenantOutcome {
  readonly summary: TenantSummary
  readonly logs: readonly FetchLogInput[]
  readonly pending: readonly PendingFiring[]
  readonly cursors: TenantCursors
  readonly baselineCursors: TenantCursors
}

const settle = async <T>(
  what: string,
  errors: string[],
  read: () => Promise<T>,
): Promise<T | null> => {
  try {
    return await read()
  } catch (error) {
    errors.push(`${what}: ${describeError(error)}`)

    return null
  }
}

const gatherTenants = async (
  cms: CmsClient,
  tenants: readonly UserSettingsDoc[],
): Promise<readonly TenantWork[]> => {
  const owners = tenants.map((settings) => settings.owner)
  const errors: string[] = []
  const [holdingsByOwner, researchByOwner, alertsByOwner] = await Promise.all([
    settle('holdings lookup', errors, () => cms.listOpenHoldings(owners)),
    settle('watched research lookup', errors, () => cms.listWatchedResearch(owners)),
    settle('alert lookup', errors, () => cms.listActiveAlerts(owners)),
  ])

  return tenants.map((settings) => {
    const holdings = holdingsByOwner?.get(settings.owner) ?? []
    const research = researchByOwner?.get(settings.owner) ?? []

    return {
      settings,
      holdings,
      research,
      alerts: alertsByOwner?.get(settings.owner) ?? [],
      heldSymbols: symbolsToPrice(holdings),
      watchedSymbols: symbolsWatched(research),
      priceable: holdingsByOwner !== null,
      researchReadable: researchByOwner !== null,
      alertsReadable: alertsByOwner !== null,
      errors,
    }
  })
}

const byId = <T extends { readonly id: number }>(rows: readonly T[]): ReadonlyMap<number, T> =>
  new Map(rows.map((row) => [row.id, row]))

const subjectsOf = (work: TenantWork): SubjectSource => ({
  research: byId(work.research),
  holdings: byId(work.holdings),
})

const EMPTY_CURSORS: TenantCursors = new Map()

const skipTenant = (
  work: TenantWork,
  retries: readonly PendingFiring[],
  cursors: TenantCursors,
): TenantOutcome => ({
  summary: {
    owner: work.settings.owner,
    baseCurrency: work.settings.baseCurrency,
    heldSymbols: [],
    watchedSymbols: work.watchedSymbols,
    quotesFailed: 0,
    symbolsNeverResolved: 0,
    watchedFailed: 0,
    totalValue: 0,
    stale: false,
    staleCount: 0,
    unvaluedCount: 0,
    snapshotAction: 'skipped-unreadable',
    alertsEvaluated: 0,
    alertsFired: 0,
    alertsMailed: false,
    alertsPushed: 0,
    errors: work.errors,
  },
  logs: [],
  pending: retries,
  cursors,
  baselineCursors: cursors,
})

const runTenant = async (
  env: Env,
  closing: CmsClient,
  work: TenantWork,
  shared: SharedPrices,
  retries: readonly PendingFiring[] = [],
  cursors: TenantCursors = EMPTY_CURSORS,
): Promise<TenantOutcome> => {
  if (!work.priceable) {
    return skipTenant(work, retries, cursors)
  }

  const errors = [...work.errors]
  const { baseCurrency, owner } = work.settings
  const held = new Set(work.heldSymbols)
  const holdings = work.holdings.map(toNetWorthHolding)
  const breakdown = computeNetWorth({
    baseCurrency,
    holdings,
    prices: shared.prices,
    fxRates: shared.fxRates,
    thresholds: {
      priceStaleAfterMinutes: work.settings.priceStaleAfterMinutes,
      fxStaleAfterHours: work.settings.fxStaleAfterHours,
      manualValueStaleAfterDays: work.settings.manualValueStaleAfterDays,
    },
    asOf: shared.startedAt,
  })
  const snapshot = await upsertSnapshot(
    closing,
    owner,
    breakdown,
    shared.snapshotDate,
    shared.startedAt,
    errors,
  )
  const [alerts, pruned] = await Promise.all([
    evaluateAlerts(env, {
      cms: closing,
      owner,
      ownerEmail: work.settings.ownerEmail,
      emailLanguage: work.settings.emailLanguage,
      alerts: work.alerts,
      ...subjectsOf(work),
      prices: shared.fresh,
      previous: shared.previous,
      closes: shared.closes,
      researchReadable: work.researchReadable ?? true,
      closesReadable: shared.closesReadable ?? true,
      cursors,
      ...(shared.splits === undefined ? {} : { splits: shared.splits }),
      retries,
      now: shared.startedAt,
    }),
    pruneAcknowledgedEvents(closing, owner, shared.startedAt),
  ])

  const splits = shared.splits ?? new Map<string, string>()

  errors.push(...alerts.errors, ...pruned.errors)
  await reportDrift(
    env,
    closing,
    work.settings,
    { holdings: work.holdings, breakdown, splits },
    shared.startedAt,
    errors,
  )

  if (shared.scheduled === true) {
    await sendSummary(
      env,
      closing,
      work.settings,
      { holdings: work.holdings, breakdown, prices: shared.previous, fresh: shared.fresh, splits },
      shared.startedAt,
      errors,
    )
  }

  return {
    summary: {
      owner,
      baseCurrency,
      heldSymbols: work.heldSymbols,
      watchedSymbols: work.watchedSymbols,
      quotesFailed: work.heldSymbols.filter(
        (symbol) => shared.unresolved.has(symbol) && !shared.neverResolved.has(symbol),
      ).length,
      symbolsNeverResolved: work.heldSymbols.filter((symbol) => shared.neverResolved.has(symbol))
        .length,
      watchedFailed: work.watchedSymbols.filter(
        (symbol) => !held.has(symbol) && shared.unresolved.has(symbol),
      ).length,
      totalValue: breakdown.netWorth,
      stale: breakdown.stale,
      staleCount: breakdown.staleCount,
      unvaluedCount: breakdown.unvaluedCount,
      snapshotAction: snapshot.action,
      alertsEvaluated: alerts.evaluated,
      alertsFired: alerts.fired,
      alertsMailed: alerts.mailed,
      alertsPushed: alerts.pushed,
      errors,
    },
    logs: snapshot.log === null ? [] : [snapshot.log],
    pending: alerts.pending,
    cursors: work.alertsReadable === false ? cursors : alerts.cursors,
    baselineCursors: work.alertsReadable === false ? cursors : alerts.baselineCursors,
  }
}

export type { SharedPrices, TenantOutcome, TenantSummary, TenantWork }
export { gatherTenants, runTenant, subjectsOf }
