import {
  computeNetWorth,
  type LatestMarket,
  type NetWorthBreakdown,
  type NetWorthHolding,
  PRICES_ORIGIN,
  previousDayClose,
  withinRateLimit,
} from '@portfolio/shared'
import { currentUser } from './cms.server'
import {
  type AccountDoc,
  getSettings,
  type HoldingDoc,
  listAccounts,
  listHoldings,
  listSnapshots,
  readMarket,
  type SnapshotPoint,
} from './cms-docs.server'
import type { CmsReader } from './cms-read.server'
import { log } from './log.server'

const SNAPSHOT_DAYS = 30

const OK = 200

const ACCEPTED = 202

const MULTI_STATUS = 207

export interface Portfolio {
  readonly breakdown: NetWorthBreakdown
  readonly holdings: readonly HoldingDoc[]
  readonly accounts: readonly AccountDoc[]
  readonly snapshots: readonly SnapshotPoint[]
  readonly timeZone: string
  readonly splits: LatestMarket['splits']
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

export async function computePortfolio(cms: CmsReader): Promise<Portfolio> {
  const asOf = new Date()
  const [settings, holdings, accounts, stored, market] = await Promise.all([
    getSettings(cms),
    listHoldings(cms),
    listAccounts(cms),
    listSnapshots(cms, SNAPSHOT_DAYS),
    readMarket(cms, 'mine'),
  ])
  const breakdown = computeNetWorth({
    baseCurrency: settings.baseCurrency,
    holdings: holdings.map(toNetWorthHolding),
    prices: [...market.prices.values()],
    fxRates: market.fxRates,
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
    timeZone: settings.timeZone,
    splits: market.splits,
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
  if (status === ACCEPTED) {
    return {
      state: 'skipped',
      message:
        'Prices are being refreshed for every account right now. Reload in a minute to see them.',
    }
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

export async function refreshPrices(env: Env, owner: number): Promise<RefreshResult> {
  const allowed = await withinRateLimit({
    binding: 'EXPORT_LIMITER',
    key: `refresh:${owner}`,
    limiter: env.EXPORT_LIMITER,
    log,
  })
  if (!allowed) {
    return { state: 'failed', message: 'Please wait a minute before refreshing prices again.' }
  }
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
  const init: RequestInit = {
    method: 'POST',
    headers: { 'X-Refresh-Token': token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner }),
  }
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

export async function refreshAfterSave(env: Env, request: Request): Promise<void> {
  const user = await currentUser(env, request)
  if (user !== null) {
    await refreshPrices(env, user.id)
  }
}
