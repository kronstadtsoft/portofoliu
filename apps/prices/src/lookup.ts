import { type CurrencyCode, describeError, inBatches } from '@portfolio/shared'
import { type ChainOutcome, isSafeQuoteSymbol, resolveQuote } from '@portfolio/shared/quotes'
import type { CmsClient } from './cms'
import type { FxRateDoc, PriceDoc } from './cmsTypes'
import { mapLimited } from './pool'

const QUOTE_CONCURRENCY = 8

const QUOTE_BATCH_SIZE = 20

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
  readonly backedOff?: ReadonlySet<string>
  readonly lastCheckedAt?: ReadonlyMap<string, string>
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
  readonly deadline?: AbortSignal
  readonly resolve?: (symbol: string) => Promise<ChainOutcome>
}

const roundRobinCollect = (
  queues: readonly (readonly string[])[],
  perTenantLimit: number,
  selected: Set<string>,
  globalCap: number,
): readonly string[] => {
  const cursors = queues.map(() => 0)
  const taken = queues.map(() => 0)
  const collected: string[] = []

  while (selected.size < globalCap) {
    let progressed = false

    for (let index = 0; index < queues.length; index += 1) {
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

const compareStalestFirst =
  (lastCheckedAt: ReadonlyMap<string, string>) =>
  (left: string, right: string): number => {
    const leftAt = lastCheckedAt.get(left) ?? ''
    const rightAt = lastCheckedAt.get(right) ?? ''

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
  const backedOff = options.backedOff ?? new Set<string>()
  const lastCheckedAt = options.lastCheckedAt ?? new Map<string, string>()
  const byStalest = compareStalestFirst(lastCheckedAt)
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
  const heldPlanned = roundRobinCollect(validHeldByTenant, maxHeldPerTenant, selected, globalCap)
  const watchedPlanned = roundRobinCollect(
    validWatchedByTenant,
    maxWatchedPerTenant,
    selected,
    globalCap,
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

const settleQuotes = async (
  symbols: readonly string[],
  onBatch?: (outcomes: readonly ChainOutcome[]) => Promise<void> | void,
  {
    concurrency = QUOTE_CONCURRENCY,
    batchSize = QUOTE_BATCH_SIZE,
    deadline,
    resolve = (symbol: string) => resolveQuote(symbol),
  }: SettleQuotesOptions = {},
): Promise<readonly ChainOutcome[]> => {
  const safeSymbols = symbols.filter(isSafeQuoteSymbol)
  const allOutcomes: ChainOutcome[] = []

  for (let offset = 0; offset < safeSymbols.length; offset += batchSize) {
    if (deadline?.aborted === true) {
      break
    }

    const chunk = safeSymbols.slice(offset, offset + batchSize)
    const settled = await mapLimited(chunk, concurrency, (symbol) =>
      deadline?.aborted === true ? Promise.resolve(null) : resolve(symbol),
    )
    const batchOutcomes = settled.filter((outcome): outcome is ChainOutcome => outcome !== null)

    if (batchOutcomes.length > 0) {
      allOutcomes.push(...batchOutcomes)
      await onBatch?.(batchOutcomes)
    }
  }

  return allOutcomes
}

const batchLatest = async <K extends string, T>(
  keys: readonly K[],
  errors: string[],
  what: string,
  list: (batch: readonly K[]) => Promise<ReadonlyMap<string, T>>,
  one: (key: K) => Promise<T | null>,
  deadline?: AbortSignal,
): Promise<ReadonlyMap<string, T>> => {
  const latest = new Map<string, T>()
  const fallbackKeys: K[] = []

  for (const batch of inBatches(keys)) {
    if (deadline?.aborted === true) {
      break
    }

    try {
      const found = await list(batch)

      for (const [key, doc] of found) {
        latest.set(key, doc)
      }

      // An empty batch response means none of the requested keys exist yet, so single-key
      // fallbacks cannot recover a crowded row and would only amplify CMS reads.
      if (found.size > 0) {
        for (const key of batch) {
          if (!latest.has(key)) {
            fallbackKeys.push(key)
          }
        }
      }
    } catch (error) {
      errors.push(`latest ${what} lookup: ${describeError(error)}`)
      fallbackKeys.push(...batch)
    }
  }

  if (fallbackKeys.length > 0 && deadline?.aborted !== true) {
    await mapLimited(fallbackKeys, QUOTE_CONCURRENCY, async (key) => {
      if (deadline?.aborted === true) {
        return
      }

      try {
        const doc = await one(key)

        if (doc !== null) {
          latest.set(key, doc)
        }
      } catch (error) {
        errors.push(`latest ${what} lookup for ${key}: ${describeError(error)}`)
      }
    })
  }

  return latest
}

const settleLatestPrices = (
  cms: CmsClient,
  symbols: readonly string[],
  errors: string[],
  deadline?: AbortSignal,
): Promise<ReadonlyMap<string, PriceDoc>> =>
  batchLatest(
    symbols,
    errors,
    'price',
    (batch) => cms.listLatestPrices(batch),
    (symbol) => cms.getLatestPrice(symbol),
    deadline,
  )

const settleLatestFxRates = (
  cms: CmsClient,
  base: CurrencyCode,
  quotes: readonly CurrencyCode[],
  errors: string[],
): Promise<ReadonlyMap<string, FxRateDoc>> =>
  batchLatest(
    quotes,
    errors,
    `fx for ${base}`,
    (batch) => cms.listLatestFxRates(base, batch),
    (quote) => cms.getLatestFxRate(base, quote),
  )

export type { PlannedSymbols, SettleQuotesOptions, SymbolPlanOptions, TenantSymbols }
export {
  collectHeldSymbols,
  GLOBAL_SYMBOL_CAP,
  MAX_HELD_PER_TENANT,
  MAX_WATCHED_PER_TENANT,
  planSymbols,
  QUOTE_BATCH_SIZE,
  QUOTE_CONCURRENCY,
  settleLatestFxRates,
  settleLatestPrices,
  settleQuotes,
}
