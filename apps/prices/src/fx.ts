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

const FRANKFURTER_ENDPOINT = 'https://api.frankfurter.dev/v1/latest'

const ER_API_ENDPOINT = 'https://open.er-api.com/v6/latest'

const MILLISECONDS_PER_SECOND = 1000

interface FxQuote {
  readonly base: CurrencyCode
  readonly quote: CurrencyCode
  readonly rate: number
  readonly at: string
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
): readonly FxQuote[] => {
  const rates: FxQuote[] = []

  for (const quote of wanted) {
    const rate = quote === base ? undefined : asFiniteNumber(table[quote])

    if (rate !== undefined && rate > 0) {
      rates.push({ base, quote, rate, at })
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

  const rates = collectRates(base, wanted, table, at.toISOString())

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
  const at = updatedUnix === undefined ? now : new Date(updatedUnix * MILLISECONDS_PER_SECOND)
  const rates = collectRates(base, wanted, table, at.toISOString())

  return rates.length === 0
    ? fxFailed('no-rates', 'er-api quoted none of the requested currencies')
    : { ok: true, rates }
}

const fetchFrankfurter = async (
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
): Promise<FxResult> => {
  const symbols = wanted.filter((code) => code !== base).join(',')
  const response = await fetchText(
    `${FRANKFURTER_ENDPOINT}?base=${base}&symbols=${symbols}`,
    'application/json',
    'frankfurter',
  )

  if (!response.ok) {
    return fxFailed(response.kind, response.message)
  }

  return parseFrankfurter(base, wanted, parseJson(response.body))
}

const fetchErApi = async (
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
): Promise<FxResult> => {
  const response = await fetchText(`${ER_API_ENDPOINT}/${base}`, 'application/json', 'er-api')

  if (!response.ok) {
    return fxFailed(response.kind, response.message)
  }

  return parseErApi(base, wanted, parseJson(response.body), new Date())
}

const FX_PROVIDERS: readonly {
  readonly id: FxSource
  readonly fetchRates: (base: CurrencyCode, wanted: readonly CurrencyCode[]) => Promise<FxResult>
}[] = [
  { id: 'frankfurter', fetchRates: fetchFrankfurter },
  { id: 'er-api', fetchRates: fetchErApi },
]

const fetchFxRates = async (
  base: CurrencyCode,
  wanted: readonly CurrencyCode[],
): Promise<FxOutcome> => {
  const attempts: FxAttempt[] = []
  const needed = wanted.filter((code) => code !== base)

  if (needed.length === 0) {
    return { source: null, rates: [], attempts }
  }

  for (const provider of FX_PROVIDERS) {
    const result = await provider.fetchRates(base, needed)

    if (result.ok) {
      attempts.push({
        source: provider.id,
        ok: true,
        message: `${result.rates.length} of ${needed.length} rates`,
      })

      return { source: provider.id, rates: result.rates, attempts }
    }

    attempts.push({
      source: provider.id,
      ok: false,
      message: `${result.failure.kind}: ${result.failure.message}`,
    })
  }

  return { source: null, rates: [], attempts }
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
export { fetchFxRates, parseErApi, parseFrankfurter, toCurrencyList }
