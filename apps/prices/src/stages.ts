import {
  buildFxIndex,
  describeError,
  type NetWorthFxRate,
  type NetWorthPrice,
} from '@portfolio/shared'
import {
  type ChainOutcome,
  describeAttempts,
  type Quote,
  type QuoteDividend,
  type QuoteSplit,
} from '@portfolio/shared/quotes'
import { decidePriceObservation, type ObservationDecision } from './admission'
import type { CmsClient } from './cms'
import type { FetchLogInput, PriceInput } from './cmsInputs'
import type { PriceDoc } from './cmsTypes'
import { type Confirmation, confirmedValue, confirmStored } from './confirm'
import { toNetWorthPrice } from './mapping'
import { CMS_WRITE_CONCURRENCY, mapLimited } from './pool'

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
  /** The latest split each written quote reports, by symbol. */
  readonly splits: ReadonlyMap<string, string>
  readonly logs: readonly FetchLogInput[]
  readonly errors: readonly string[]
}

interface AppliedObservation {
  readonly decision: ObservationDecision
  readonly price: NetWorthPrice | null
  readonly written: boolean
  readonly confirmation: Confirmation | null
  readonly split: QuoteSplit | undefined
  readonly log: FetchLogInput | null
  readonly error: string | null
}

const pushDefined = <T>(target: T[], value: T | null): void => {
  if (value !== null) {
    target.push(value)
  }
}

const latestSplitAt = (
  left: string | undefined,
  right: string | null | undefined,
): string | undefined => {
  const second = right ?? undefined

  if (left === undefined) {
    return second
  }

  if (second === undefined) {
    return left
  }

  return Date.parse(left) >= Date.parse(second) ? left : second
}

const SPLIT_CARRY_WINDOW_MS = 31 * 24 * 60 * 60 * 1000

const splitFields = (
  split: QuoteSplit | undefined,
  known: PriceDoc | undefined,
  quoteAt: string,
): Pick<PriceInput, 'splitAt' | 'splitRatio'> => {
  if (split !== undefined) {
    return { splitAt: split.at, splitRatio: split.ratio }
  }

  const storedAt = known?.splitAt ?? null

  if (storedAt === null) {
    return {}
  }

  const splitMs = Date.parse(storedAt)
  const quoteMs = Date.parse(quoteAt)

  if (
    Number.isNaN(splitMs) ||
    Number.isNaN(quoteMs) ||
    splitMs > quoteMs ||
    quoteMs - splitMs > SPLIT_CARRY_WINDOW_MS
  ) {
    return {}
  }

  const ratio = known?.splitRatio ?? null

  return ratio !== null && ratio > 0
    ? { splitAt: storedAt, splitRatio: ratio }
    : { splitAt: storedAt }
}

const DIVIDEND_CARRY_WINDOW_MS = 100 * 24 * 60 * 60 * 1000

/**
 * The dividend of this quote, or the stored one while the member may still be waiting for it. A
 * split from that day on changes the unit it was paid on, and is forgotten before the dividend is,
 * so the amount goes at once. It also goes when the price changes its currency.
 */
const dividendFields = (
  dividend: QuoteDividend | undefined,
  known: PriceDoc | undefined,
  { at: quoteAt, currency }: Pick<Quote, 'at' | 'currency'>,
  splitAt: string | undefined,
): Pick<PriceInput, 'dividendDay' | 'dividendAmount'> => {
  const storedDay = known?.dividendDay?.slice(0, 10)
  const stored =
    storedDay === undefined
      ? undefined
      : {
          day: storedDay,
          amount: known?.currency === currency ? (known.dividendAmount ?? null) : null,
        }
  const latest =
    stored === undefined || (dividend !== undefined && dividend.day >= stored.day)
      ? dividend
      : stored

  if (
    latest === undefined ||
    Date.parse(quoteAt) - Date.parse(latest.day) > DIVIDEND_CARRY_WINDOW_MS
  ) {
    return {}
  }

  const isSplitSince = splitAt !== undefined && splitAt.slice(0, latest.day.length) >= latest.day

  return {
    dividendDay: `${latest.day}T00:00:00.000Z`,
    ...(latest.amount === null || isSplitSince ? {} : { dividendAmount: latest.amount }),
  }
}

const applyPriceDecision = async (
  cms: CmsClient,
  outcome: ChainOutcome,
  decision: ObservationDecision,
  known: PriceDoc | undefined,
  at: Date,
): Promise<AppliedObservation> => {
  const fallback = known === undefined ? null : toNetWorthPrice(known)

  switch (decision.kind) {
    case 'unavailable':
      return {
        decision,
        price: fallback,
        written: false,
        confirmation: null,
        split: undefined,
        log: {
          symbol: outcome.symbol,
          source: decision.source,
          ok: false,
          message: decision.message,
          at: at.toISOString(),
        },
        error: null,
      }

    case 'conflict':
      return {
        decision,
        price: fallback,
        written: false,
        confirmation: null,
        split: undefined,
        log: {
          symbol: outcome.symbol,
          source: decision.source,
          ok: false,
          message: decision.message,
          at: at.toISOString(),
        },
        error: decision.error,
      }

    case 'unchanged':
      return {
        decision,
        price: toNetWorthPrice(decision.known),
        written: false,
        confirmation: null,
        split: outcome.quote?.splits?.at(-1),
        log: null,
        error: null,
      }

    case 'confirmed':
      return {
        decision,
        price: toNetWorthPrice(decision.known),
        written: false,
        confirmation: decision.confirmation,
        split: outcome.quote?.splits?.at(-1),
        log: null,
        error: null,
      }

    case 'accepted':
      try {
        const carriedSplit = splitFields(decision.split, known, decision.quote.at)
        const created = await cms.createPrice({
          symbol: outcome.symbol,
          price: decision.quote.price,
          currency: decision.quote.currency,
          source: decision.source,
          fetchedAt: decision.quote.at,
          checkedAt: at.toISOString(),
          ...carriedSplit,
          ...dividendFields(decision.quote.dividend, known, decision.quote, carriedSplit.splitAt),
        })

        return {
          decision,
          price: toNetWorthPrice(created),
          written: true,
          confirmation: null,
          split:
            decision.split ??
            (carriedSplit.splitAt !== undefined && carriedSplit.splitRatio !== undefined
              ? { at: carriedSplit.splitAt, ratio: carriedSplit.splitRatio }
              : undefined),
          log: {
            symbol: outcome.symbol,
            source: decision.source,
            ok: true,
            message: decision.attemptsMessage,
            at: at.toISOString(),
          },
          error: null,
        }
      } catch (error) {
        const message = describeError(error)

        return {
          decision,
          price: fallback,
          written: false,
          confirmation: null,
          split: undefined,
          log: {
            symbol: outcome.symbol,
            source: decision.source,
            ok: false,
            message: `write rejected — ${message}`,
            at: at.toISOString(),
          },
          error: `price write for ${outcome.symbol}: ${message}`,
        }
      }

    default: {
      const unexpected: never = decision

      throw new Error(`unhandled observation decision: ${JSON.stringify(unexpected)}`)
    }
  }
}

const quarantinedObservation = (outcome: ChainOutcome, at: Date): AppliedObservation => {
  const source = outcome.source ?? outcome.attempts.at(-1)?.source ?? 'manual'
  const message = `quarantined — stored price row for ${outcome.symbol} failed decoding; write skipped to preserve magnitude guard`
  const error = `price write for ${outcome.symbol}: ${message}`

  return {
    decision: {
      kind: 'conflict',
      reason: 'invalid-price',
      known: undefined,
      source,
      message,
      error,
    },
    price: null,
    written: false,
    confirmation: null,
    split: undefined,
    log: {
      symbol: outcome.symbol,
      source,
      ok: false,
      message,
      at: at.toISOString(),
    },
    error,
  }
}

const storePrices = async (
  cms: CmsClient,
  outcomes: readonly ChainOutcome[],
  latest: ReadonlyMap<string, PriceDoc>,
  at: Date,
  held: ReadonlySet<string>,
  confirmWindows: ReadonlyMap<string, number>,
  fxRates: readonly NetWorthFxRate[] = [],
  quarantined: ReadonlySet<string> = new Set(),
): Promise<PriceStageResult> => {
  const prices: NetWorthPrice[] = []
  const logs: FetchLogInput[] = []
  const errors: string[] = []
  const unresolved: string[] = []
  const neverResolved: string[] = []
  const heldFailures: ChainOutcome[] = []
  const fresh = new Map<string, NetWorthPrice>()
  const splits = new Map<string, string>()
  const fxIndex = fxRates.length === 0 ? undefined : buildFxIndex(fxRates, 'EUR')
  let written = 0
  let resolved = 0
  let failed = 0
  let heldNeverResolved = 0
  let watchedFailed = 0
  let rejected = 0

  const results = await mapLimited(outcomes, CMS_WRITE_CONCURRENCY, async (outcome) => {
    if (quarantined.has(outcome.symbol)) {
      return {
        outcome,
        result: quarantinedObservation(outcome, at),
      }
    }

    const known = latest.get(outcome.symbol)
    const decision = decidePriceObservation({
      outcome,
      known,
      at,
      confirmWindow: confirmWindows.get(outcome.symbol) ?? 0,
      fxIndex,
    })

    return {
      outcome,
      result: await applyPriceDecision(cms, outcome, decision, known, at),
    }
  })
  const confirmed = await confirmStored(
    cms,
    'prices',
    results.flatMap(({ result }) => result.confirmation ?? []),
    at,
  )

  for (const { outcome, result } of results) {
    const price =
      result.price === null ? null : confirmedValue(result.price, result.confirmation, confirmed)
    const backsAHolding = held.has(outcome.symbol)
    const known = latest.get(outcome.symbol)
    const everStored = known !== undefined

    pushDefined(prices, price)
    pushDefined(logs, result.log)

    if (result.decision.kind !== 'conflict' || backsAHolding) {
      pushDefined(errors, result.error)
    }

    const recordSplit = (): void => {
      const splitAt = latestSplitAt(result.split?.at, known?.splitAt)

      if (splitAt !== undefined) {
        splits.set(outcome.symbol, splitAt)
      }
    }

    switch (result.decision.kind) {
      case 'accepted':
        if (result.written && price !== null) {
          written += 1
          resolved += 1
          fresh.set(outcome.symbol, price)
          recordSplit()
        }
        break

      case 'unchanged':
        resolved += 1

        if (price !== null) {
          fresh.set(outcome.symbol, price)
          recordSplit()
        }
        break

      case 'confirmed':
        if (result.confirmation !== null && confirmed.confirmedIds.has(result.confirmation.id)) {
          resolved += 1

          if (price !== null) {
            fresh.set(outcome.symbol, price)
            recordSplit()
          }
        }
        break

      case 'conflict':
        if (backsAHolding) {
          rejected += 1
        } else {
          watchedFailed += 1
        }
        break

      case 'unavailable':
        unresolved.push(outcome.symbol)

        if (!everStored) {
          neverResolved.push(outcome.symbol)
        }

        if (backsAHolding) {
          heldFailures.push(outcome)
        }

        failed += backsAHolding && everStored ? 1 : 0
        heldNeverResolved += backsAHolding && !everStored ? 1 : 0
        watchedFailed += backsAHolding ? 0 : 1
        break

      default: {
        const unexpected: never = result.decision

        throw new Error(`unhandled observation decision: ${JSON.stringify(unexpected)}`)
      }
    }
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
      const merged = latestSplitAt(splits.get(symbol), at)

      if (merged !== undefined) {
        splits.set(symbol, merged)
      }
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

    const mergedSplit = latestSplitAt(splits.get(symbol), doc.splitAt)

    if (mergedSplit !== undefined) {
      splits.set(symbol, mergedSplit)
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
  await mapLimited(entries, CMS_WRITE_CONCURRENCY, async (entry) => {
    try {
      await cms.logFetch(entry)
    } catch (error) {
      errors.push(`fetch-log write for ${entry.symbol}: ${describeError(error)}`)
    }
  })
}

export type { PriceStageResult, UnpricedSymbol }
export { mergePriceStages, pushDefined, storePrices, writeFetchLog }
