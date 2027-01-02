import { asNonEmptyString, asRecord } from '@portfolio/shared'
import type { CmsReader } from './cms-read.server'

/** What the first version of the phone app says of itself. Later ones know every currency. */
const FIRST_APP = /^mobile\/0\.1\.0\b/u

const ITS_CURRENCIES: ReadonlySet<string> = new Set([
  'EUR',
  'USD',
  'GBP',
  'RON',
  'CHF',
  'JPY',
  'CAD',
  'AUD',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'HUF',
  'CZK',
])

const ONE_RECORD = /^\/api\/[a-z-]+\/\d+$/u

/** Each currency in a record by its place there, such as `manualValue.currency`. */
const currenciesIn = (value: unknown, place = ''): readonly (readonly [string, string])[] =>
  Object.entries(asRecord(value) ?? {}).flatMap(([key, inner]) => {
    const at = `${place}${key}`
    const code = /currency$/iu.test(key) ? asNonEmptyString(inner) : undefined
    return code === undefined ? currenciesIn(inner, `${at}.`) : [[at, code] as const]
  })

/**
 * The currency that an edit from the first phone app would lose, or null. Its editors open an
 * amount in a currency that they do not know as one in the base currency, and would save it so.
 */
export async function currencyLostBy(
  request: Request,
  cms: Pick<CmsReader, 'readMaybe'>,
  path: string,
  body: Record<string, unknown>,
): Promise<string | null> {
  const sent = currenciesIn(body)
  if (
    !FIRST_APP.test(request.headers.get('X-Portofoliu-Client') ?? '') ||
    !ONE_RECORD.test(path) ||
    !sent.some(([, code]) => ITS_CURRENCIES.has(code))
  ) {
    return null
  }
  const stored = new Map(currenciesIn(await cms.readMaybe(`${path}?depth=0`)))
  const lost = sent.flatMap(([place, code]) => {
    const was = stored.get(place)
    return was === undefined || was === code || ITS_CURRENCIES.has(was) ? [] : [was]
  })
  return lost[0] ?? null
}
