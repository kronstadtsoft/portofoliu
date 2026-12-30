import {
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  type CurrencyCode,
  type FxSource,
  fetchText,
  parseJson,
  toCurrencyCode,
} from '@portfolio/shared'
import { startOfUtcDayIso } from './time'

const FRANKFURTER_ORIGIN = 'https://api.frankfurter.dev/v1'

const FRANKFURTER_ENDPOINT = `${FRANKFURTER_ORIGIN}/latest`

const ER_API_ENDPOINT = 'https://open.er-api.com/v6/latest'

const MILLISECONDS_PER_SECOND = 1000

interface FxQuote {
  readonly base: CurrencyCode
  readonly quote: CurrencyCode
  readonly rate: number
  readonly at: string
  readonly source: FxSource
}

interface FxFailure {
  readonly kind: 'network' | 'http' | 'parse' | 'no-rates'
  readonly message: string
}

type FxResult =
  | { readonly ok: true; readonly rates: readonly FxQuote[] }
  | { readonly ok: false; readonly failure: FxFailure }

interface FxAttempt {
  readonly source: FxSource
  readonly ok: boolean
  readonly message: string
}

interface FxOutcome {
  readonly source: FxSource | null
  readonly rates: readonly FxQuote[]
  readonly attempts: readonly FxAttempt[]
}

const fxFailed = (kind: FxFailure['kind'], message: string): FxResult => ({
  ok: false,
  failure: { kind, message },
})

const collectRates = (
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
  table: Record<string, unknown>,
  at: string,
  source: FxSource,
): readonly FxQuote[] => {
  const rates: FxQuote[] = []

  for (const quote of wanted) {
    const rate = quote === base ? undefined : asFiniteNumber(table[quote])

    if (rate !== undefined && rate > 0) {
      rates.push({ base, quote, rate, at, source })
    }
  }

  return rates
}

const parseFrankfurter = (
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
  payload: unknown,
): FxResult => {
  const root = asRecord(payload)
  const table = asRecord(root?.['rates'])

  if (root === undefined || table === undefined) {
    return fxFailed('parse', 'frankfurter response carried no rates object')
  }

  const day = asNonEmptyString(root['date'])

  if (day === undefined) {
    return fxFailed('parse', 'frankfurter response carried no date')
  }

  const at = new Date(`${day}T00:00:00.000Z`)

  if (Number.isNaN(at.getTime())) {
    return fxFailed('parse', `frankfurter date ${day} is unreadable`)
  }

  const rates = collectRates(base, wanted, table, at.toISOString(), 'frankfurter')

  return rates.length === 0
    ? fxFailed('no-rates', 'frankfurter quoted none of the requested currencies')
    : { ok: true, rates }
}

const parseErApi = (
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
  payload: unknown,
  now: Date,
): FxResult => {
  const root = asRecord(payload)
  const table = asRecord(root?.['rates'])

  if (root === undefined || table === undefined) {
    return fxFailed('parse', 'er-api response carried no rates object')
  }

  if (asNonEmptyString(root['result']) !== 'success') {
    return fxFailed('parse', 'er-api did not report success')
  }

  const updatedUnix = asFiniteNumber(root['time_last_update_unix'])
  const rawAt = updatedUnix === undefined ? now : new Date(updatedUnix * MILLISECONDS_PER_SECOND)
  const at = Number.isNaN(rawAt.getTime()) ? startOfUtcDayIso(now) : startOfUtcDayIso(rawAt)
  const rates = collectRates(base, wanted, table, at, 'er-api')

  return rates.length === 0
    ? fxFailed('no-rates', 'er-api quoted none of the requested currencies')
    : { ok: true, rates }
}

const fetchFrankfurter = async (
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
  signal?: AbortSignal,
): Promise<FxResult> => {
  const symbols = wanted.filter((code) => code !== base).join(',')
  const response = await fetchText(
    `${FRANKFURTER_ENDPOINT}?base=${base}&symbols=${symbols}`,
    'application/json',
    'frankfurter',
    undefined,
    signal === undefined ? undefined : { signal },
  )

  if (!response.ok) {
    return fxFailed(response.kind, response.message)
  }

  return parseFrankfurter(base, wanted, parseJson(response.body))
}

const fetchErApi = async (
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
  signal?: AbortSignal,
): Promise<FxResult> => {
  const response = await fetchText(
    `${ER_API_ENDPOINT}/${base}`,
    'application/json',
    'er-api',
    undefined,
    signal === undefined ? undefined : { signal },
  )

  if (!response.ok) {
    return fxFailed(response.kind, response.message)
  }

  return parseErApi(base, wanted, parseJson(response.body), new Date())
}

const FX_PROVIDERS: readonly {
  readonly id: FxSource
  readonly fetchRates: (
    base: CurrencyCode,
    wanted: readonly CurrencyCode[],
    signal?: AbortSignal,
  ) => Promise<FxResult>
}[] = [
  { id: 'frankfurter', fetchRates: fetchFrankfurter },
  { id: 'er-api', fetchRates: fetchErApi },
]

const isAborted = (signal: AbortSignal | undefined): boolean => signal?.aborted === true

const fetchFxRates = async (
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
  signal?: AbortSignal,
): Promise<FxOutcome> => {
  const attempts: FxAttempt[] = []
  const rates: FxQuote[] = []
  let remaining = wanted.filter((code) => code !== base)

  if (remaining.length === 0 || isAborted(signal)) {
    return { source: null, rates: [], attempts }
  }

  for (const provider of FX_PROVIDERS) {
    if (remaining.length === 0 || isAborted(signal)) {
      break
    }

    const result = await provider.fetchRates(base, remaining, signal)

    if (result.ok) {
      const covered = new Set(result.rates.map((rate) => rate.quote))

      attempts.push({
        source: provider.id,
        ok: true,
        message: `${result.rates.length} of ${remaining.length} rates`,
      })
      rates.push(...result.rates)
      remaining = remaining.filter((code) => !covered.has(code))
    } else {
      attempts.push({
        source: provider.id,
        ok: false,
        message: `${result.failure.kind}: ${result.failure.message}`,
      })
    }
  }

  return { source: rates[0]?.source ?? null, rates, attempts }
}

const toCurrencyList = (codes: Iterable<string>): readonly CurrencyCode[] => {
  const seen = new Set<CurrencyCode>()

  for (const code of codes) {
    const currency = toCurrencyCode(code)

    if (currency !== undefined) {
      seen.add(currency)
    }
  }

  return [...seen].sort()
}

export type { FxAttempt, FxFailure, FxOutcome, FxQuote, FxResult }
export { FRANKFURTER_ORIGIN, fetchFxRates, parseErApi, parseFrankfurter, toCurrencyList }
