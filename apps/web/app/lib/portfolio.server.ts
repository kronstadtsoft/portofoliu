import {
  computeNetWorth,
  distanceFromTargets,
  type LatestMarket,
  type NetWorthBreakdown,
  type NetWorthHolding,
  PRICES_ORIGIN,
  previousDayClose,
  type TargetRow,
  withinRateLimit,
} from '@portfolio/shared'
import { counted, t } from '../i18n/text'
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
import { asArray, asNumber, asRecord } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { log } from './log.server'

const SNAPSHOT_DAYS = 30

const OK = 200

const ACCEPTED = 202

const MULTI_STATUS = 207

const REFRESH_TIMEOUT_MS = 15_000

const MAX_NAMED_SYMBOLS = 5

// Mirrors `isSafeQuoteSymbol` in `@portfolio/shared/quotes` without importing that subpath,
// which intentionally keeps quote scrapers out of the `portfolio-web` worker bundle.
const SAFE_SYMBOL = /^[A-Za-z0-9.=^_-]{1,24}$/

export type RefreshKind = 'manual' | 'auto'

export interface Portfolio {
  readonly breakdown: NetWorthBreakdown
  /** How far each category is from the member's target, or null when there is nothing to compare. */
  readonly targets: readonly TargetRow[] | null
  readonly holdings: readonly HoldingDoc[]
  readonly accounts: readonly AccountDoc[]
  readonly snapshots: readonly SnapshotPoint[]
  readonly timeZone: string
  readonly splits: LatestMarket['splits']
  readonly dividends: LatestMarket['dividends']
  readonly fxRates: LatestMarket['fxRates']
  readonly previousClose: SnapshotPoint | null
}

export type RefreshState = 'ok' | 'partial' | 'failed' | 'skipped'

export interface RefreshResult {
  readonly state: RefreshState
  readonly message: string
  /** Why it failed, for a client that has its own words for it. */
  readonly code?: 'refresh-busy' | 'refresh-timeout' | 'refresh-failed'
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
    targets:
      settings.targets === null ? null : distanceFromTargets(breakdown.byKind, settings.targets),
    splits: market.splits,
    dividends: market.dividends,
    fxRates: market.fxRates,
    previousClose: previousDayClose(snapshots, asOf),
  }
}

function devRefreshOrigin(env: Env): string | null {
  const url = env.PRICES_DEV_URL
  return url === undefined || url === '' ? null : url.replace(/\/+$/, '')
}

function safeHeldSymbols(summary: Record<string, unknown>): readonly string[] {
  const seen = new Set<string>()
  const symbols: string[] = []
  for (const entry of asArray(summary['unpricedHeld'])) {
    const raw = asRecord(entry)?.['symbol']
    if (typeof raw === 'string') {
      const symbol = raw.trim()
      if (SAFE_SYMBOL.test(symbol) && !symbol.includes('..') && !seen.has(symbol)) {
        seen.add(symbol)
        symbols.push(symbol)
      }
    }
  }
  return symbols
}

function formatSymbolList(symbols: readonly string[]): string {
  if (symbols.length <= MAX_NAMED_SYMBOLS) {
    return symbols.join(', ')
  }
  return t('{value} and {value2} more', {
    value: symbols.slice(0, MAX_NAMED_SYMBOLS).join(', '),
    value2: symbols.length - MAX_NAMED_SYMBOLS,
  })
}

function matchesOwnerScope(summary: Record<string, unknown>, owner: number): boolean {
  const perTenant = summary['perTenant']
  if (perTenant === undefined) {
    return true
  }
  if (!Array.isArray(perTenant) || perTenant.length !== 1) {
    return false
  }
  return asNumber(asRecord(perTenant[0])?.['owner']) === owner
}

function deferredNotice(count: number): string {
  if (count <= 0) {
    return ''
  }
  const sentence =
    count === 1
      ? t('One holding was deferred to the next refresh.')
      : t('{count} deferred to the next refresh.', {
          count: counted(count, 'holding was', 'holdings were'),
        })
  return ` ${sentence}`
}

function summarizePartial(body: unknown, owner: number): RefreshResult {
  const summary = asRecord(body)
  if (summary !== null && !matchesOwnerScope(summary, owner)) {
    return {
      state: 'partial',
      message: t(
        'The refresh ran, but some symbols failed. The figures below are the ones that did arrive.',
      ),
    }
  }
  const symbols = summary === null ? [] : safeHeldSymbols(summary)
  const partial = summary?.['partial'] === true
  const quotesFailed = asNumber(summary?.['quotesFailed']) ?? 0
  const quotesRejected = asNumber(summary?.['quotesRejected']) ?? 0
  const deferredHeldCount = Math.max(0, Math.trunc(asNumber(summary?.['deferredHeldCount']) ?? 0))
  const deferred = deferredNotice(deferredHeldCount)

  if (symbols.length > 0) {
    const named = formatSymbolList(symbols)
    return {
      state: 'partial',
      message: partial
        ? t(
            'The refresh ran out of time and could not price {named}.{deferred} The figures below are the ones that did arrive.',
            { named, deferred },
          )
        : t(
            'The refresh ran, but could not price {named}.{deferred} The figures below are the ones that did arrive.',
            { named, deferred },
          ),
    }
  }
  if (partial) {
    return {
      state: 'partial',
      message: t(
        'The refresh ran out of time before finishing every holding.{deferred} The figures below are the ones that did arrive.',
        { deferred },
      ),
    }
  }
  if (quotesRejected > 0 && quotesFailed === 0) {
    return {
      state: 'partial',
      message: t(
        'The refresh ran, but {count} held back for safety.{deferred} The figures below are the ones that did arrive.',
        {
          count:
            quotesRejected === 1
              ? t('one quote was')
              : counted(quotesRejected, 'quote was', 'quotes were'),
          deferred,
        },
      ),
    }
  }
  if (deferredHeldCount > 0 && quotesFailed === 0) {
    return {
      state: 'partial',
      message: t(
        'The refresh ran, and {count} deferred to the next refresh. The figures below are the ones that did arrive.',
        {
          count:
            deferredHeldCount === 1
              ? t('one holding was')
              : counted(deferredHeldCount, 'holding was', 'holdings were'),
        },
      ),
    }
  }
  return {
    state: 'partial',
    message: t(
      'The refresh ran, but some symbols failed.{deferred} The figures below are the ones that did arrive.',
      { deferred },
    ),
  }
}

async function summarize(response: Response, owner: number): Promise<RefreshResult> {
  if (response.status === OK) {
    return { state: 'ok', message: t('Prices refreshed.') }
  }
  if (response.status === ACCEPTED) {
    return {
      state: 'skipped',
      message: t(
        'Prices are being refreshed for every account right now. Reload in a minute to see them.',
      ),
    }
  }
  if (response.status === MULTI_STATUS) {
    const body = await response.json().catch(() => null)
    return summarizePartial(body, owner)
  }
  return {
    state: 'failed',
    code: 'refresh-failed',
    message: t('The price refresh was refused ({status}). Nothing was refreshed.', {
      status: response.status,
    }),
  }
}

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
}

export async function refreshPrices(
  env: Env,
  owner: number,
  kind: RefreshKind = 'manual',
): Promise<RefreshResult> {
  const allowed = await withinRateLimit({
    binding: 'REFRESH_LIMITER',
    key: kind === 'auto' ? `refresh-auto:${owner}` : `refresh-manual:${owner}`,
    limiter: env.REFRESH_LIMITER,
    log,
  })
  if (!allowed) {
    return {
      state: 'failed',
      code: 'refresh-busy',
      message: t('Please wait a minute before refreshing prices again.'),
    }
  }
  const devOrigin = import.meta.env.DEV ? devRefreshOrigin(env) : null
  if (import.meta.env.DEV && devOrigin === null) {
    return {
      state: 'skipped',
      message: t(
        'Refresh does nothing in dev. Set PRICES_DEV_URL in apps/web/.dev.vars to aim it at a running prices worker.',
      ),
    }
  }
  const token = env.REFRESH_TOKEN
  if (token === undefined || token === '') {
    return {
      state: 'failed',
      code: 'refresh-failed',
      message: t('The price refresh is not set up on this server. Nothing was refreshed.'),
    }
  }
  const init: RequestInit = {
    method: 'POST',
    headers: { 'X-Refresh-Token': token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner }),
    signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
  }
  try {
    const response =
      devOrigin === null
        ? await env.PRICES.fetch(`${PRICES_ORIGIN}/refresh`, init)
        : await fetch(`${devOrigin}/refresh`, init)
    return await summarize(response, owner)
  } catch (error) {
    if (isTimeoutError(error)) {
      return {
        state: 'failed',
        code: 'refresh-timeout',
        message: t(
          'The price refresh timed out. Prices may still arrive — reload in a minute to check.',
        ),
      }
    }
    return {
      state: 'failed',
      code: 'refresh-failed',
      message: t('The price refresh could not be reached. Nothing was refreshed.'),
    }
  }
}

export async function refreshAfterSave(env: Env, source: number | Request): Promise<void> {
  let owner: number | undefined
  if (typeof source === 'number') {
    owner = source
  } else {
    try {
      owner = (await currentUser(env, source))?.id
    } catch {
      return
    }
  }
  if (owner !== undefined) {
    await refreshPrices(env, owner, 'auto')
  }
}
