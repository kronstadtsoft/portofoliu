import { describeError, type NetWorthPrice } from '@portfolio/shared'
import { type ChainOutcome, describeAttempts, type QuoteSplit } from '@portfolio/shared/quotes'
import type { CmsClient } from './cms'
import type { FetchLogInput, PriceInput } from './cmsInputs'
import type { PriceDoc } from './cmsTypes'
import { type Confirmation, checkOlderAnswer, confirmedValue, confirmStored } from './confirm'
import { magnitudeAnomaly } from './magnitude'
import { isNewer, toNetWorthPrice } from './mapping'

interface UnpricedSymbol {
  readonly symbol: string
  readonly reason: string
  readonly neverPriced: boolean
}

interface PriceStageResult {
  readonly prices: readonly NetWorthPrice[]
  readonly written: number
  readonly confirmed: number
  readonly resolved: number
  readonly failed: number
  readonly heldNeverResolved: number
  readonly watchedFailed: number
  readonly rejected: number
  readonly unresolved: readonly string[]
  readonly neverResolved: readonly string[]
  readonly unpricedHeld: readonly UnpricedSymbol[]
  readonly fresh: ReadonlyMap<string, NetWorthPrice>
  /** The latest split each answered quote reports, by symbol. */
  readonly splits: ReadonlyMap<string, string>
  readonly logs: readonly FetchLogInput[]
  readonly errors: readonly string[]
}

interface SymbolPriceOutcome {
  readonly price: NetWorthPrice | null
  readonly written: boolean
  readonly confirmation: Confirmation | null
  readonly resolved: boolean
  readonly rejected: boolean
  readonly log: FetchLogInput | null
  readonly error: string | null
}

const pushDefined = <T>(target: T[], value: T | null): void => {
  if (value !== null) {
    target.push(value)
  }
}

const priceOutcome = (
  price: NetWorthPrice | null,
  over: Partial<SymbolPriceOutcome> = {},
): SymbolPriceOutcome => ({
  price,
  written: false,
  confirmation: null,
  resolved: true,
  rejected: false,
  log: null,
  error: null,
  ...over,
})

const splitFields = (split: QuoteSplit | undefined): Pick<PriceInput, 'splitAt' | 'splitRatio'> =>
  split === undefined ? {} : { splitAt: split.at, splitRatio: split.ratio }

const storeOneSymbol = async (
  cms: CmsClient,
  outcome: ChainOutcome,
  split: QuoteSplit | undefined,
  known: PriceDoc | undefined,
  at: Date,
  confirmWindow: number,
): Promise<SymbolPriceOutcome> => {
  const fallback = known === undefined ? null : toNetWorthPrice(known)
  const { quote, source } = outcome
  const attempted = describeAttempts(outcome.attempts)

  if (quote === null || source === null) {
    return priceOutcome(fallback, {
      resolved: false,
      log: {
        symbol: outcome.symbol,
        source: outcome.attempts.at(-1)?.source ?? 'manual',
        ok: false,
        message: attempted,
        at: at.toISOString(),
      },
    })
  }

  const anomaly = magnitudeAnomaly(quote, known)

  if (anomaly !== null) {
    return priceOutcome(fallback, {
      rejected: true,
      log: { symbol: outcome.symbol, source, ok: false, message: anomaly, at: at.toISOString() },
      error: `price write for ${outcome.symbol}: ${anomaly}`,
    })
  }

  if (known !== undefined && !isNewer(quote.at, known.fetchedAt)) {
    return priceOutcome(
      fallback,
      checkOlderAnswer(
        { value: quote.price, unit: quote.currency, at: quote.at },
        {
          value: known.price,
          unit: known.currency,
          at: known.fetchedAt,
          checkedAt: known.checkedAt,
        },
        { id: known.id, label: outcome.symbol, source },
        at,
        confirmWindow,
      ),
    )
  }

  try {
    const created = await cms.createPrice({
      symbol: outcome.symbol,
      price: quote.price,
      currency: quote.currency,
      source,
      fetchedAt: quote.at,
      checkedAt: at.toISOString(),
      ...splitFields(split),
    })

    return priceOutcome(toNetWorthPrice(created), {
      written: true,
      log: {
        symbol: outcome.symbol,
        source,
        ok: true,
        message: attempted,
        at: at.toISOString(),
      },
    })
  } catch (error) {
    const message = describeError(error)

    return priceOutcome(fallback, {
      log: {
        symbol: outcome.symbol,
        source,
        ok: false,
        message: `write rejected — ${message}`,
        at: at.toISOString(),
      },
      error: `price write for ${outcome.symbol}: ${message}`,
    })
  }
}

const storePrices = async (
  cms: CmsClient,
  outcomes: readonly ChainOutcome[],
  latest: ReadonlyMap<string, PriceDoc>,
  at: Date,
  held: ReadonlySet<string>,
  confirmWindows: ReadonlyMap<string, number>,
): Promise<PriceStageResult> => {
  const prices: NetWorthPrice[] = []
  const logs: FetchLogInput[] = []
  const errors: string[] = []
  const unresolved: string[] = []
  const neverResolved: string[] = []
  const heldFailures: ChainOutcome[] = []
  const fresh = new Map<string, NetWorthPrice>()
  const splits = new Map<string, string>()
  let written = 0
  let resolved = 0
  let failed = 0
  let heldNeverResolved = 0
  let watchedFailed = 0
  let rejected = 0

  const results = await Promise.all(
    outcomes.map(async (outcome) => {
      const split = outcome.quote?.splits?.at(-1)

      return {
        outcome,
        split,
        result: await storeOneSymbol(
          cms,
          outcome,
          split,
          latest.get(outcome.symbol),
          at,
          confirmWindows.get(outcome.symbol) ?? 0,
        ),
      }
    }),
  )
  const confirmed = await confirmStored(
    cms,
    'prices',
    results.flatMap(({ result }) => result.confirmation ?? []),
    at,
  )

  for (const { outcome, split, result } of results) {
    const price =
      result.price === null ? null : confirmedValue(result.price, result.confirmation, confirmed)

    pushDefined(prices, price)
    pushDefined(logs, result.log)
    pushDefined(errors, result.error)

    const backsAHolding = held.has(outcome.symbol)
    const everStored = latest.has(outcome.symbol)

    if (split !== undefined) {
      splits.set(outcome.symbol, split.at)
    }

    if (result.resolved && result.error === null && price !== null) {
      fresh.set(outcome.symbol, price)
    } else if (!result.resolved) {
      unresolved.push(outcome.symbol)

      if (!everStored) {
        neverResolved.push(outcome.symbol)
      }

      if (backsAHolding) {
        heldFailures.push(outcome)
      }
    }

    written += result.written ? 1 : 0
    resolved += result.resolved ? 1 : 0
    failed += !result.resolved && backsAHolding && everStored ? 1 : 0
    heldNeverResolved += !result.resolved && backsAHolding && !everStored ? 1 : 0
    watchedFailed += !result.resolved && !backsAHolding ? 1 : 0
    rejected += result.rejected ? 1 : 0
  }

  const never = new Set(neverResolved)
  const unpricedHeld = heldFailures.map(
    (outcome): UnpricedSymbol => ({
      symbol: outcome.symbol,
      reason:
        outcome.attempts.length === 0
          ? 'no source supports this symbol'
          : describeAttempts(outcome.attempts),
      neverPriced: never.has(outcome.symbol),
    }),
  )

  return {
    prices,
    written,
    confirmed: confirmed.confirmedIds.size,
    resolved,
    failed,
    heldNeverResolved,
    watchedFailed,
    rejected,
    unresolved,
    neverResolved,
    unpricedHeld,
    fresh,
    splits,
    logs: [...logs, ...confirmed.logs],
    errors: [...errors, ...confirmed.errors],
  }
}

const mergePriceStages = (
  batches: readonly PriceStageResult[],
  latest: ReadonlyMap<string, PriceDoc>,
): PriceStageResult => {
  const prices: NetWorthPrice[] = []
  const pricedSymbols = new Set<string>()
  const fresh = new Map<string, NetWorthPrice>()
  const splits = new Map<string, string>()
  const unresolved: string[] = []
  const neverResolved: string[] = []
  const unpricedHeld: UnpricedSymbol[] = []
  const logs: FetchLogInput[] = []
  const errors: string[] = []
  let written = 0
  let confirmed = 0
  let resolved = 0
  let failed = 0
  let heldNeverResolved = 0
  let watchedFailed = 0
  let rejected = 0

  for (const batch of batches) {
    for (const price of batch.prices) {
      prices.push(price)
      pricedSymbols.add(price.symbol)
    }

    for (const [symbol, price] of batch.fresh) {
      fresh.set(symbol, price)
    }

    for (const [symbol, at] of batch.splits) {
      splits.set(symbol, at)
    }

    unresolved.push(...batch.unresolved)
    neverResolved.push(...batch.neverResolved)
    unpricedHeld.push(...batch.unpricedHeld)
    logs.push(...batch.logs)
    errors.push(...batch.errors)
    written += batch.written
    confirmed += batch.confirmed
    resolved += batch.resolved
    failed += batch.failed
    heldNeverResolved += batch.heldNeverResolved
    watchedFailed += batch.watchedFailed
    rejected += batch.rejected
  }

  for (const [symbol, doc] of latest) {
    if (!pricedSymbols.has(symbol)) {
      prices.push(toNetWorthPrice(doc))
    }
  }

  return {
    prices,
    written,
    confirmed,
    resolved,
    failed,
    heldNeverResolved,
    watchedFailed,
    rejected,
    unresolved,
    neverResolved,
    unpricedHeld,
    fresh,
    splits,
    logs,
    errors,
  }
}

const writeFetchLog = async (
  cms: CmsClient,
  entries: readonly FetchLogInput[],
  errors: string[],
): Promise<void> => {
  await Promise.all(
    entries.map(async (entry) => {
      try {
        await cms.logFetch(entry)
      } catch (error) {
        errors.push(`fetch-log write for ${entry.symbol}: ${describeError(error)}`)
      }
    }),
  )
}

export type { PriceStageResult, UnpricedSymbol }
export { mergePriceStages, pushDefined, storePrices, writeFetchLog }
