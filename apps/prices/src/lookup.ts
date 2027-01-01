import { describeError } from '@portfolio/shared'
import { type ChainOutcome, isSafeQuoteSymbol, resolveQuote } from '@portfolio/shared/quotes'
import type { CmsClient } from './cms'
import { recordMalformedMarket, type StoredMarket } from './cmsQuery'
import { mapLimited, waitFor } from './pool'

const QUOTE_CONCURRENCY = 5

const QUOTE_BATCH_SIZE = 20

const QUOTE_STAGGER_MS = 75

const QUOTE_RETRY_DELAY_MS = 300

const TRANSIENT_HTTP_STATUSES: ReadonlySet<number> = new Set([
  429, 500, 502, 503, 504, 520, 521, 522, 524, 525,
])

const MAX_HELD_PER_TENANT = 100

const MAX_WATCHED_PER_TENANT = 50

const GLOBAL_SYMBOL_CAP = 500

interface TenantSymbols {
  readonly heldSymbols: readonly string[]
  readonly watchedSymbols: readonly string[]
}

interface SymbolPlanOptions {
  readonly maxHeldPerTenant?: number
  readonly maxWatchedPerTenant?: number
  readonly globalCap?: number
  readonly startOffset?: number
  readonly backedOff?: ReadonlySet<string>
  readonly lastCheckedAt?: ReadonlyMap<string, string>
  readonly lastAttemptedAt?: ReadonlyMap<string, string>
}

interface PlannedSymbols {
  readonly symbols: readonly string[]
  readonly heldSymbols: readonly string[]
  readonly watchedSymbols: readonly string[]
  readonly allHeldSymbols: readonly string[]
  readonly deferredHeldCount: number
  readonly malformedCount: number
  readonly skippedBackoffCount: number
}

interface SettleQuotesOptions {
  readonly concurrency?: number
  readonly batchSize?: number
  readonly staggerMs?: number
  readonly retryDelayMs?: number
  readonly deadline?: AbortSignal
  readonly onAttemptStart?: (symbol: string) => void
  readonly resolve?: (symbol: string, signal?: AbortSignal) => Promise<ChainOutcome>
}

const roundRobinCollect = (
  queues: readonly (readonly string[])[],
  perTenantLimit: number,
  selected: Set<string>,
  globalCap: number,
  startOffset = 0,
): readonly string[] => {
  const count = queues.length

  if (count === 0) {
    return []
  }

  const offset = ((Math.trunc(startOffset) % count) + count) % count
  const cursors = queues.map(() => 0)
  const taken = queues.map(() => 0)
  const collected: string[] = []

  while (selected.size < globalCap) {
    let progressed = false

    for (let step = 0; step < count; step += 1) {
      const index = (offset + step) % count

      if (selected.size >= globalCap) {
        break
      }

      if ((taken[index] ?? 0) < perTenantLimit) {
        const queue = queues[index] ?? []
        let cursor = cursors[index] ?? 0

        while (cursor < queue.length && selected.has(queue[cursor] ?? '')) {
          cursor += 1
        }

        cursors[index] = cursor

        const symbol = queue[cursor]

        if (symbol !== undefined) {
          selected.add(symbol)
          collected.push(symbol)
          cursors[index] = cursor + 1
          taken[index] = (taken[index] ?? 0) + 1
          progressed = true
        }
      }
    }

    if (!progressed) {
      break
    }
  }

  return collected
}

const freshnessAt = (
  symbol: string,
  lastAttemptedAt: ReadonlyMap<string, string>,
  lastCheckedAt: ReadonlyMap<string, string>,
): string => {
  const attempted = lastAttemptedAt.get(symbol) ?? ''
  const checked = lastCheckedAt.get(symbol) ?? ''

  return attempted >= checked ? attempted : checked
}

const compareStalestFirst =
  (lastAttemptedAt: ReadonlyMap<string, string>, lastCheckedAt: ReadonlyMap<string, string>) =>
  (left: string, right: string): number => {
    const leftAt = freshnessAt(left, lastAttemptedAt, lastCheckedAt)
    const rightAt = freshnessAt(right, lastAttemptedAt, lastCheckedAt)

    return leftAt === rightAt ? 0 : leftAt.localeCompare(rightAt)
  }

const collectHeldSymbols = (tenants: readonly TenantSymbols[]): readonly string[] => {
  const symbols = new Set<string>()

  for (const tenant of tenants) {
    for (const symbol of tenant.heldSymbols) {
      if (isSafeQuoteSymbol(symbol)) {
        symbols.add(symbol)
      }
    }
  }

  return [...symbols].sort()
}

const planSymbols = (
  tenants: readonly TenantSymbols[],
  options: SymbolPlanOptions = {},
): PlannedSymbols => {
  const maxHeldPerTenant = options.maxHeldPerTenant ?? MAX_HELD_PER_TENANT
  const maxWatchedPerTenant = options.maxWatchedPerTenant ?? MAX_WATCHED_PER_TENANT
  const globalCap = options.globalCap ?? GLOBAL_SYMBOL_CAP
  const startOffset = options.startOffset ?? 0
  const backedOff = options.backedOff ?? new Set<string>()
  const lastCheckedAt = options.lastCheckedAt ?? new Map<string, string>()
  const lastAttemptedAt = options.lastAttemptedAt ?? new Map<string, string>()
  const byStalest = compareStalestFirst(lastAttemptedAt, lastCheckedAt)
  const malformed = new Set<string>()
  const skippedBackoff = new Set<string>()
  const allHeld = new Set<string>()

  const validHeldByTenant = tenants.map((tenant) =>
    [...new Set(tenant.heldSymbols)]
      .filter((symbol) => {
        if (isSafeQuoteSymbol(symbol)) {
          allHeld.add(symbol)
          return true
        }

        malformed.add(symbol)

        return false
      })
      .sort(byStalest),
  )
  const validWatchedByTenant = tenants.map((tenant) =>
    [...new Set(tenant.watchedSymbols)]
      .filter((symbol) => {
        if (!isSafeQuoteSymbol(symbol)) {
          malformed.add(symbol)

          return false
        }

        if (backedOff.has(symbol)) {
          skippedBackoff.add(symbol)

          return false
        }

        return true
      })
      .sort(byStalest),
  )

  const selected = new Set<string>()
  const heldPlanned = roundRobinCollect(
    validHeldByTenant,
    maxHeldPerTenant,
    selected,
    globalCap,
    startOffset,
  )
  const watchedPlanned = roundRobinCollect(
    validWatchedByTenant,
    maxWatchedPerTenant,
    selected,
    globalCap,
    startOffset,
  )
  const allHeldSymbols = [...allHeld].sort()
  const deferredHeldCount = allHeldSymbols.filter((symbol) => !selected.has(symbol)).length

  return {
    symbols: [...heldPlanned, ...watchedPlanned],
    heldSymbols: heldPlanned,
    watchedSymbols: watchedPlanned,
    allHeldSymbols,
    deferredHeldCount,
    malformedCount: malformed.size,
    skippedBackoffCount: skippedBackoff.size,
  }
}

const isTransientFailure = (outcome: ChainOutcome): boolean => {
  if (outcome.quote !== null) {
    return false
  }

  const last = outcome.attempts.at(-1)

  if (last === undefined) {
    return false
  }

  if (last.kind === 'network') {
    return true
  }

  return last.kind === 'http' && last.status !== null && TRANSIENT_HTTP_STATUSES.has(last.status)
}

const isAborted = (signal: AbortSignal | undefined): boolean => signal?.aborted === true

const resolveWithRetry = async (
  symbol: string,
  resolve: (symbol: string, signal?: AbortSignal) => Promise<ChainOutcome> = (target, signal) =>
    resolveQuote(target, undefined, signal),
  options: { readonly deadline?: AbortSignal | undefined; readonly retryDelayMs?: number } = {},
): Promise<ChainOutcome> => {
  const { deadline, retryDelayMs = QUOTE_RETRY_DELAY_MS } = options
  const first = await resolve(symbol, deadline)

  if (!isTransientFailure(first) || isAborted(deadline)) {
    return first
  }

  await waitFor(retryDelayMs, deadline)

  if (isAborted(deadline)) {
    return first
  }

  const second = await resolve(symbol, deadline)

  // Preserve both passes in failure diagnostics while keeping successful retry outcomes clean so
  // admission does not mistake a primary retry for a fallback attempt.
  return second.quote !== null
    ? second
    : { ...second, attempts: [...first.attempts, ...second.attempts] }
}

const settleQuotes = async (
  symbols: readonly string[],
  onBatch?: (outcomes: readonly ChainOutcome[]) => Promise<void> | void,
  {
    concurrency = QUOTE_CONCURRENCY,
    batchSize = QUOTE_BATCH_SIZE,
    staggerMs = QUOTE_STAGGER_MS,
    retryDelayMs = QUOTE_RETRY_DELAY_MS,
    deadline,
    onAttemptStart,
    resolve = (symbol: string, signal?: AbortSignal) => resolveQuote(symbol, undefined, signal),
  }: SettleQuotesOptions = {},
): Promise<readonly ChainOutcome[]> => {
  const safeSymbols = symbols.filter(isSafeQuoteSymbol)
  const allOutcomes: ChainOutcome[] = []

  for (let offset = 0; offset < safeSymbols.length; offset += batchSize) {
    if (deadline?.aborted === true) {
      break
    }

    const chunk = safeSymbols.slice(offset, offset + batchSize)
    const settled = await mapLimited(
      chunk,
      concurrency,
      async (symbol) => {
        if (isAborted(deadline)) {
          return null
        }

        onAttemptStart?.(symbol)

        const outcome = await resolveWithRetry(symbol, resolve, { deadline, retryDelayMs })

        return isAborted(deadline) && outcome.quote === null ? null : outcome
      },
      { staggerMs, ...(deadline === undefined ? {} : { signal: deadline }) },
    )
    const batchOutcomes = settled.filter((outcome): outcome is ChainOutcome => outcome !== null)

    if (batchOutcomes.length > 0) {
      allOutcomes.push(...batchOutcomes)
      await onBatch?.(batchOutcomes)
    }
  }

  return allOutcomes
}

// Null when the read failed: an unknown stored price is not "never stored", and storing against
// it would skip the magnitude guard and every confirmation, so the caller stores nothing instead.
const settleLatestMarket = async (
  cms: CmsClient,
  symbols: readonly string[],
  errors: string[],
  options?: { readonly rates?: boolean },
): Promise<StoredMarket | null> => {
  try {
    const market = await cms.latestMarket(symbols, options)

    recordMalformedMarket(market, errors)

    return market
  } catch (error) {
    errors.push(`stored market lookup: ${describeError(error)}`)

    return null
  }
}

export type { PlannedSymbols, SettleQuotesOptions, SymbolPlanOptions, TenantSymbols }
export {
  collectHeldSymbols,
  GLOBAL_SYMBOL_CAP,
  isTransientFailure,
  MAX_HELD_PER_TENANT,
  MAX_WATCHED_PER_TENANT,
  planSymbols,
  QUOTE_BATCH_SIZE,
  QUOTE_CONCURRENCY,
  QUOTE_RETRY_DELAY_MS,
  QUOTE_STAGGER_MS,
  resolveWithRetry,
  settleLatestMarket,
  settleQuotes,
}
