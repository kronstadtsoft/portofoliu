import {
  computeNetWorth,
  type NetWorthBreakdown,
  type NetWorthHolding,
  PRICES_ORIGIN,
  previousDayClose,
} from '@portfolio/shared'
import {
  type AccountDoc,
  getSettings,
  type HoldingDoc,
  latestFxRates,
  latestPrices,
  listAccounts,
  listHoldings,
  listSnapshots,
  type SnapshotPoint,
} from './cms-docs.server'
import type { CmsReader } from './cms-read.server'

const SNAPSHOT_DAYS = 30

const OK = 200

const MULTI_STATUS = 207

export interface Portfolio {
  readonly breakdown: NetWorthBreakdown
  readonly holdings: readonly HoldingDoc[]
  readonly accounts: readonly AccountDoc[]
  readonly snapshots: readonly SnapshotPoint[]
  readonly excludedSnapshots: number
  readonly previousClose: SnapshotPoint | null
}

export type RefreshState = 'ok' | 'partial' | 'failed' | 'skipped'

export interface RefreshResult {
  readonly state: RefreshState
  readonly message: string
}

function toNetWorthHolding(holding: HoldingDoc): NetWorthHolding {
  const money = holding.manualValue
  return {
    id: holding.id,
    name: holding.name,
    kind: holding.kind,
    valuation: holding.valuation,
    accountId: holding.accountId,
    symbol: holding.symbol,
    quantity: holding.quantity,
    unitMultiplier: holding.unitMultiplier,
    manualValue:
      money === null || money.currency === null
        ? null
        : { amount: money.amount, currency: money.currency, asOf: holding.manualValueAsOf },
    closedAt: holding.closedAt,
    lifecycle: holding.lifecycle,
  }
}

function pricedSymbols(holdings: readonly HoldingDoc[]): readonly string[] {
  const symbols = new Set<string>()
  for (const holding of holdings) {
    const symbol = holding.symbol?.trim() ?? ''
    if (holding.closedAt === null && holding.valuation === 'price-feed' && symbol !== '') {
      symbols.add(symbol)
    }
  }
  return [...symbols].sort()
}

export async function computePortfolio(cms: CmsReader): Promise<Portfolio> {
  const asOf = new Date()
  const [settings, holdings, accounts, stored] = await Promise.all([
    getSettings(cms),
    listHoldings(cms),
    listAccounts(cms),
    listSnapshots(cms, SNAPSHOT_DAYS),
  ])
  const [prices, fxRates] = await Promise.all([
    latestPrices(cms, pricedSymbols(holdings)),
    latestFxRates(cms, settings.baseCurrency),
  ])
  const breakdown = computeNetWorth({
    baseCurrency: settings.baseCurrency,
    holdings: holdings.map(toNetWorthHolding),
    prices: [...prices.values()],
    fxRates,
    thresholds: {
      priceStaleAfterMinutes: settings.priceStaleAfterMinutes,
      fxStaleAfterHours: settings.fxStaleAfterHours,
      manualValueStaleAfterDays: settings.manualValueStaleAfterDays,
    },
    asOf,
  })
  const snapshots = stored.filter((point) => point.baseCurrency === settings.baseCurrency)
  return {
    breakdown,
    holdings,
    accounts,
    snapshots,
    excludedSnapshots: stored.length - snapshots.length,
    previousClose: previousDayClose(snapshots, asOf),
  }
}

function devRefreshOrigin(env: Env): string | null {
  const url = env.PRICES_DEV_URL
  return url === undefined || url === '' ? null : url.replace(/\/+$/, '')
}

function summarize(status: number): RefreshResult {
  if (status === OK) {
    return { state: 'ok', message: 'Prices refreshed.' }
  }
  if (status === MULTI_STATUS) {
    return {
      state: 'partial',
      message:
        'The refresh ran but some symbols failed. The figures below are the ones that did arrive.',
    }
  }
  return {
    state: 'failed',
    message: `The price refresh was refused (${status}). Nothing was refreshed.`,
  }
}

export async function refreshPrices(env: Env): Promise<RefreshResult> {
  const devOrigin = import.meta.env.DEV ? devRefreshOrigin(env) : null
  if (import.meta.env.DEV && devOrigin === null) {
    return {
      state: 'skipped',
      message:
        'Refresh does nothing in dev. Set PRICES_DEV_URL in apps/web/.dev.vars to aim it at a running prices worker.',
    }
  }
  const token = env.REFRESH_TOKEN
  if (token === undefined || token === '') {
    return {
      state: 'failed',
      message: 'The price refresh is not set up on this server. Nothing was refreshed.',
    }
  }
  const init: RequestInit = { method: 'POST', headers: { 'X-Refresh-Token': token } }
  try {
    const response =
      devOrigin === null
        ? await env.PRICES.fetch(`${PRICES_ORIGIN}/refresh`, init)
        : await fetch(`${devOrigin}/refresh`, init)
    return summarize(response.status)
  } catch {
    return {
      state: 'failed',
      message: 'The price refresh could not be reached. Nothing was refreshed.',
    }
  }
}
