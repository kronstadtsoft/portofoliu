import {
  type CurrencyCode,
  currenciesInPlay,
  describeError,
  type FxSource,
  type NetWorthFxRate,
  type NetWorthPrice,
} from '@portfolio/shared'
import { describeAttempts } from '@portfolio/shared/quotes'
import type { CmsClient } from './cms'
import type { FetchLogInput } from './cmsInputs'
import type { FxRateDoc } from './cmsTypes'
import { type Confirmation, checkOlderAnswer, confirmedValue, confirmStored } from './confirm'
import { type FxOutcome, type FxQuote, fetchFxRates } from './fx'
import { isNewer, toNetWorthFxRate, toNetWorthHolding } from './mapping'
import { pushDefined } from './stages'
import type { TenantWork } from './tenantRun'

const FX_LOG_PREFIX = 'FX'

const NO_FX: FxOutcome = { source: null, rates: [], attempts: [] }

interface FxStageResult {
  readonly rates: readonly NetWorthFxRate[]
  readonly written: number
  readonly confirmed: number
  readonly logs: readonly FetchLogInput[]
  readonly errors: readonly string[]
}

type SharedFx = Omit<FxStageResult, 'rates'> & {
  readonly rates: ReadonlyMap<CurrencyCode, readonly NetWorthFxRate[]>
}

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

const storeOneRate = async (
  cms: CmsClient,
  base: CurrencyCode,
  quote: FxQuote,
  known: FxRateDoc | undefined,
  source: FxSource,
  at: Date,
  confirmWindow: number,
): Promise<FxRateOutcome> => {
  if (known !== undefined && !isNewer(quote.at, known.fetchedAt)) {
    return rateOutcome(
      toNetWorthFxRate(base, known),
      checkOlderAnswer(
        { value: quote.rate, unit: quote.quote, at: quote.at },
        { value: known.rate, unit: known.quote, at: known.fetchedAt, checkedAt: known.checkedAt },
        { id: known.id, label: pairLabel(base, quote.quote), source },
        at,
        confirmWindow,
      ),
    )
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
  const { attempts, rates: quotes, source } = outcome
  const rates: NetWorthFxRate[] = []
  const logs: FetchLogInput[] = []
  const errors: string[] = []
  const covered = new Set<string>(quotes.map((quote) => quote.quote))
  const results =
    source === null
      ? []
      : await Promise.all(
          quotes.map((quote) =>
            storeOneRate(cms, base, quote, latest.get(quote.quote), source, at, confirmWindow),
          ),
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

  if (source === null && attempts.length > 0) {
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
): ReadonlyMap<string, FxRateDoc> =>
  new Map(
    stored
      .filter((row) => row.base === base && wanted.includes(row.quote))
      .map((row) => [row.quote, row]),
  )

const settleOneBase = async (
  cms: CmsClient,
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
  stored: readonly FxRateDoc[],
  deadline: AbortSignal,
  at: Date,
  confirmWindow: number,
): Promise<FxStageResult> => {
  const errors: string[] = []
  const latest = storedAgainst(stored, base, wanted)
  const outcome = deadline.aborted ? NO_FX : await fetchFxRates(base, wanted)
  const stage = await storeFxRates(cms, base, outcome, latest, at, confirmWindow)

  errors.push(...stage.errors)

  if (!deadline.aborted && outcome.source === null) {
    errors.push(`no fx provider answered for ${base}: ${describeAttempts(outcome.attempts)}`)
  }

  return { ...stage, errors }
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
  const stages = await Promise.all(
    [...wantedByBase].map(async ([base, wanted]) => {
      const confirmWindow = confirmWindows.get(base) ?? 0
      const stage = await settleOneBase(cms, base, wanted, stored, deadline, at, confirmWindow)

      return [base, stage] as const
    }),
  )

  return {
    rates: new Map(stages.map(([base, stage]) => [base, stage.rates])),
    written: stages.reduce((total, [, stage]) => total + stage.written, 0),
    confirmed: stages.reduce((total, [, stage]) => total + stage.confirmed, 0),
    logs: stages.flatMap(([, stage]) => stage.logs),
    errors: stages.flatMap(([, stage]) => stage.errors),
  }
}

export type { SharedFx }
export { currenciesByBase, FX_LOG_PREFIX, settleSharedFx, storeFxRates }
