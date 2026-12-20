import {
  type CurrencyCode,
  currenciesInPlay,
  describeError,
  type FxSource,
  type NetWorthFxRate,
  type NetWorthPrice,
  pairKey,
} from '@portfolio/shared'
import { describeAttempts } from '@portfolio/shared/quotes'
import type { CmsClient } from './cms'
import type { FetchLogInput } from './cmsInputs'
import type { FxRateDoc } from './cmsTypes'
import {
  AGREEMENT_TOLERANCE,
  type Confirmation,
  checkOlderAnswer,
  confirmedValue,
  confirmStored,
} from './confirm'
import { type FxOutcome, type FxQuote, fetchFxRates } from './fx'
import { toNetWorthFxRate, toNetWorthHolding } from './mapping'
import { CMS_WRITE_CONCURRENCY, mapLimited } from './pool'
import { pushDefined } from './stages'
import type { TenantWork } from './tenantRun'
import { isoDateOf } from './time'

const FX_LOG_PREFIX = 'FX'

const CROSS_PROVIDER_FX_TOLERANCE = 0.015

const FX_PROVIDER_RANK: Readonly<Record<FxSource, number>> = {
  frankfurter: 2,
  'er-api': 1,
  manual: 0,
}

const NO_FX: FxOutcome = { source: null, rates: [], attempts: [] }

interface FxStageResult {
  readonly rates: readonly NetWorthFxRate[]
  readonly written: number
  readonly confirmed: number
  readonly logs: readonly FetchLogInput[]
  readonly errors: readonly string[]
}

type SharedFx = FxStageResult

interface FxRateOutcome {
  readonly rate: NetWorthFxRate | null
  readonly written: boolean
  readonly confirmation: Confirmation | null
  readonly log: FetchLogInput | null
  readonly error: string | null
}

const rateOutcome = (
  rate: NetWorthFxRate | null,
  over: Partial<FxRateOutcome> = {},
): FxRateOutcome => ({
  rate,
  written: false,
  confirmation: null,
  log: null,
  error: null,
  ...over,
})

const pairLabel = (base: CurrencyCode, quote: CurrencyCode): string =>
  `${FX_LOG_PREFIX} ${base}/${quote}`

const compareFxValueDays = (candidateAt: string, incumbentAt: string): number =>
  isoDateOf(candidateAt).localeCompare(isoDateOf(incumbentAt))

const providerRank = (source: FxSource | null): number =>
  source === null ? 0 : FX_PROVIDER_RANK[source]

const fxTolerance = (incoming: FxSource, stored: FxSource | null): number =>
  stored !== null && stored !== incoming ? CROSS_PROVIDER_FX_TOLERANCE : AGREEMENT_TOLERANCE

const storeOneRate = async (
  cms: CmsClient,
  base: CurrencyCode,
  quote: FxQuote,
  known: FxRateDoc | undefined,
  at: Date,
  confirmWindow: number,
): Promise<FxRateOutcome> => {
  const { source } = quote

  if (known !== undefined) {
    const dayDiff = compareFxValueDays(quote.at, known.fetchedAt)

    if (dayDiff <= 0) {
      return rateOutcome(
        toNetWorthFxRate(base, known),
        checkOlderAnswer(
          { value: quote.rate, unit: quote.quote, at: quote.at },
          {
            value: known.rate,
            unit: known.quote,
            at: known.fetchedAt,
            checkedAt: known.checkedAt,
          },
          { id: known.id, label: pairLabel(base, quote.quote), source },
          at,
          confirmWindow,
          fxTolerance(source, known.source),
        ),
      )
    }
  }

  try {
    const created = await cms.createFxRate({
      base,
      quote: quote.quote,
      rate: quote.rate,
      source,
      fetchedAt: quote.at,
      checkedAt: at.toISOString(),
    })

    return rateOutcome(toNetWorthFxRate(base, created), { written: true })
  } catch (error) {
    const message = describeError(error)

    return rateOutcome(known === undefined ? null : toNetWorthFxRate(base, known), {
      log: {
        symbol: pairLabel(base, quote.quote),
        source,
        ok: false,
        message: `write rejected — ${message}`,
        at: at.toISOString(),
      },
      error: `fx write for ${base}/${quote.quote}: ${message}`,
    })
  }
}

const storeFxRates = async (
  cms: CmsClient,
  base: CurrencyCode,
  outcome: FxOutcome,
  latest: ReadonlyMap<string, FxRateDoc>,
  at: Date,
  confirmWindow: number,
): Promise<FxStageResult> => {
  const { attempts, rates: quotes } = outcome
  const rates: NetWorthFxRate[] = []
  const logs: FetchLogInput[] = []
  const errors: string[] = []
  const covered = new Set<string>(quotes.map((quote) => quote.quote))
  const results = await mapLimited(quotes, CMS_WRITE_CONCURRENCY, (quote) =>
    storeOneRate(cms, base, quote, latest.get(quote.quote), at, confirmWindow),
  )
  const confirmed = await confirmStored(
    cms,
    'fx-rates',
    results.flatMap((result) => result.confirmation ?? []),
    at,
  )
  let written = 0

  for (const result of results) {
    pushDefined(
      rates,
      result.rate === null ? null : confirmedValue(result.rate, result.confirmation, confirmed),
    )
    pushDefined(logs, result.log)
    pushDefined(errors, result.error)

    written += result.written ? 1 : 0
  }

  for (const [quote, known] of latest) {
    if (!covered.has(quote)) {
      rates.push(toNetWorthFxRate(base, known))
    }
  }

  if (quotes.length === 0 && attempts.length > 0) {
    logs.push({
      symbol: `${FX_LOG_PREFIX} ${base}`,
      source: attempts.at(-1)?.source ?? 'frankfurter',
      ok: false,
      message: describeAttempts(attempts),
      at: at.toISOString(),
    })
  }

  return {
    rates,
    written,
    confirmed: confirmed.confirmedIds.size,
    logs: [...logs, ...confirmed.logs],
    errors: [...errors, ...confirmed.errors],
  }
}

const storedAgainst = (
  stored: readonly FxRateDoc[],
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
): ReadonlyMap<string, FxRateDoc> => {
  const latest = new Map<string, FxRateDoc>()

  for (const row of stored) {
    if (row.base === base && wanted.includes(row.quote)) {
      const existing = latest.get(row.quote)

      if (existing === undefined) {
        latest.set(row.quote, row)
      } else {
        const dayDiff = compareFxValueDays(row.fetchedAt, existing.fetchedAt)

        if (
          dayDiff > 0 ||
          (dayDiff === 0 && providerRank(row.source) > providerRank(existing.source)) ||
          (dayDiff === 0 &&
            providerRank(row.source) === providerRank(existing.source) &&
            Date.parse(row.checkedAt) >= Date.parse(existing.checkedAt))
        ) {
          latest.set(row.quote, row)
        }
      }
    }
  }

  return latest
}

const mergeFxRates = (
  stored: readonly FxRateDoc[],
  updated: readonly NetWorthFxRate[],
): readonly NetWorthFxRate[] => {
  const byPair = new Map<string, NetWorthFxRate>()

  const consider = (rate: NetWorthFxRate): void => {
    const key = pairKey(rate.base, rate.quote)
    const existing = byPair.get(key)

    if (existing === undefined) {
      byPair.set(key, rate)
      return
    }

    const dayDiff = compareFxValueDays(rate.fetchedAt, existing.fetchedAt)

    if (
      dayDiff > 0 ||
      (dayDiff === 0 && Date.parse(rate.checkedAt) >= Date.parse(existing.checkedAt))
    ) {
      byPair.set(key, rate)
    }
  }

  for (const doc of stored) {
    consider(toNetWorthFxRate(doc.base, doc))
  }

  for (const rate of updated) {
    consider(rate)
  }

  return [...byPair.values()]
}

const storeFetchedBase = async (
  cms: CmsClient,
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
  latest: ReadonlyMap<string, FxRateDoc>,
  outcome: FxOutcome,
  deadline: AbortSignal,
  at: Date,
  confirmWindow: number,
): Promise<FxStageResult> => {
  const errors: string[] = []
  const stage = await storeFxRates(cms, base, outcome, latest, at, confirmWindow)
  const logs = [...stage.logs]

  errors.push(...stage.errors)

  if (!deadline.aborted) {
    const covered = new Set(outcome.rates.map((rate) => rate.quote))
    const missing = wanted.filter((code) => code !== base && !covered.has(code))

    if (outcome.rates.length === 0 && missing.length > 0) {
      errors.push(`no fx provider answered for ${base}: ${describeAttempts(outcome.attempts)}`)
    } else if (missing.length > 0) {
      const details = describeAttempts(outcome.attempts)
      const failedAttempts = outcome.attempts.filter((attempt) => !attempt.ok)

      errors.push(`incomplete fx coverage for ${base} (missing ${missing.join(', ')}): ${details}`)
      logs.push({
        symbol: `${FX_LOG_PREFIX} ${base}`,
        source: failedAttempts.at(-1)?.source ?? outcome.attempts.at(-1)?.source ?? 'er-api',
        ok: false,
        message:
          failedAttempts.length > 0
            ? describeAttempts(failedAttempts)
            : `incomplete-fx — missing ${missing.join(', ')}`,
        at: at.toISOString(),
      })
    }
  }

  return { ...stage, logs, errors }
}

const currenciesByBase = (
  works: readonly TenantWork[],
  prices: readonly NetWorthPrice[],
): ReadonlyMap<CurrencyCode, readonly CurrencyCode[]> => {
  const wanted = new Map<CurrencyCode, Set<CurrencyCode>>()

  for (const work of works.filter((each) => each.priceable)) {
    const base = work.settings.baseCurrency
    const holdings = work.holdings.map(toNetWorthHolding)

    for (const code of currenciesInPlay(prices, holdings, base, new Set(work.heldSymbols))) {
      wanted.set(base, (wanted.get(base) ?? new Set<CurrencyCode>()).add(code))
    }
  }

  return new Map([...wanted].map(([base, codes]) => [base, [...codes].sort()]))
}

const settleSharedFx = async (
  cms: CmsClient,
  wantedByBase: ReadonlyMap<CurrencyCode, readonly CurrencyCode[]>,
  stored: readonly FxRateDoc[],
  deadline: AbortSignal,
  at: Date,
  confirmWindows: ReadonlyMap<CurrencyCode, number>,
): Promise<SharedFx> => {
  const fetched = await mapLimited(
    [...wantedByBase],
    CMS_WRITE_CONCURRENCY,
    async ([base, wanted]) => ({
      base,
      wanted,
      latest: storedAgainst(stored, base, wanted),
      outcome: deadline.aborted ? NO_FX : await fetchFxRates(base, wanted, deadline),
    }),
    { signal: deadline },
  )
  const stages: FxStageResult[] = []

  // Store one base at a time so nested base x quote CMS writes never exceed CMS_WRITE_CONCURRENCY.
  for (const { base, wanted, latest, outcome } of fetched) {
    stages.push(
      await storeFetchedBase(
        cms,
        base,
        wanted,
        latest,
        outcome,
        deadline,
        at,
        confirmWindows.get(base) ?? 0,
      ),
    )
  }

  return {
    rates: mergeFxRates(
      stored,
      stages.flatMap((stage) => stage.rates),
    ),
    written: stages.reduce((total, stage) => total + stage.written, 0),
    confirmed: stages.reduce((total, stage) => total + stage.confirmed, 0),
    logs: stages.flatMap((stage) => stage.logs),
    errors: stages.flatMap((stage) => stage.errors),
  }
}

export type { SharedFx }
export {
  CROSS_PROVIDER_FX_TOLERANCE,
  currenciesByBase,
  FX_LOG_PREFIX,
  mergeFxRates,
  settleSharedFx,
  storeFxRates,
}
