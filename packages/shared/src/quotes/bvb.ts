import { toCurrencyCode } from '../currencies'
import { fetchText } from '../http'
import { folded } from '../textSearch'
import { wallClockToUtc } from '../time'
import type { CurrencyCode } from '../types'
import { QUOTE_TIMEOUT_MS, type QuoteResult, type QuoteSource, quoteFailed, quoteOk } from './types'

const BVB_ENDPOINT =
  'https://www.bvb.ro/FinancialInstruments/Details/FinancialInstrumentsDetails.aspx'

const BVB_TIME_ZONE = 'Europe/Bucharest'

const BVB_ACCEPT_LANGUAGE = 'ro-RO,ro;q=0.9'

const BVB_SYMBOL_SHAPE = /^([A-Z0-9]{1,8})\.RO$/

const LAST_PRICE_LABEL = 'ultimul pret'

/** What the page of a symbol that Bucharest does not list says, in place of every table. */
const NO_SUCH_LISTING = 'cerere invalida'

const TIMESTAMP_LABEL = 'data/ora'

const CURRENCY_LABELS: readonly string[] = ['moneda', 'currency', 'trading currency']

const ROW_SHAPE = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi

const CELL_SHAPE = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi

const BLANK_SHAPE = /(?:&nbsp;|\s)+/g

const TIMESTAMP_SHAPE = /(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2}):(\d{2})/

interface LabelledRow {
  readonly label: string
  readonly value: string
}

type BvbCurrencyResult =
  | { readonly ok: true; readonly currency: CurrencyCode }
  | { readonly ok: false; readonly raw: string }

const bvbTicker = (symbol: string): string | undefined =>
  BVB_SYMBOL_SHAPE.exec(symbol.trim().toUpperCase())?.[1]

const bvbUrl = (ticker: string): string => `${BVB_ENDPOINT}?s=${ticker}`

const parseRomanianNumber = (raw: string): number =>
  Number(raw.replaceAll('.', '').replace(',', '.'))

const stripTags = (html: string): string => {
  let out = ''
  let cursor = 0

  while (cursor < html.length) {
    const open = html.indexOf('<', cursor)
    if (open === -1) {
      out += html.slice(cursor)
      break
    }
    const close = html.indexOf('>', open + 1)
    if (close === -1) {
      out += html.slice(cursor)
      break
    }
    out += `${html.slice(cursor, open)} `
    cursor = close + 1
  }

  return out
}

const cellText = (html: string): string => stripTags(html).replace(BLANK_SHAPE, ' ').trim()

const labelledRows = (html: string): readonly LabelledRow[] => {
  const rows: LabelledRow[] = []

  for (const [, body] of html.matchAll(ROW_SHAPE)) {
    const cells = [...(body ?? '').matchAll(CELL_SHAPE)].map(([, cell]) => cellText(cell ?? ''))
    const [label, value] = cells

    if (label !== undefined && value !== undefined) {
      rows.push({ label: folded(label), value })
    }
  }

  return rows
}

const rowIndexFor = (rows: readonly LabelledRow[], label: string, from: number): number =>
  rows.findIndex((row, index) => index >= from && row.label.startsWith(label))

const parseBvbCurrency = (rows: readonly LabelledRow[]): BvbCurrencyResult => {
  const currencyRow = rows.find(
    (row) =>
      row.value.trim() !== '' && CURRENCY_LABELS.some((label) => row.label.startsWith(label)),
  )

  if (currencyRow === undefined) {
    return { ok: true, currency: 'RON' }
  }

  const currency = toCurrencyCode(currencyRow.value)

  return currency === undefined ? { ok: false, raw: currencyRow.value } : { ok: true, currency }
}

const parseBvbTimestamp = (
  rows: readonly LabelledRow[],
  fromIndex: number,
  fallback: Date,
): string => {
  const index = rowIndexFor(rows, TIMESTAMP_LABEL, fromIndex)
  const match = index === -1 ? null : TIMESTAMP_SHAPE.exec(rows[index]?.value ?? '')

  if (match === null) {
    return fallback.toISOString()
  }

  const [, day, month, year, hour, minute, second] = match
  const wallClock = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  )

  return wallClockToUtc(wallClock, BVB_TIME_ZONE).toISOString()
}

const parseBvbDetails = (symbol: string, html: string, now: Date): QuoteResult => {
  const canonicalSymbol = symbol.trim()
  const rows = labelledRows(html)
  const priceIndex = rowIndexFor(rows, LAST_PRICE_LABEL, 0)

  if (rows.length === 0 && folded(cellText(html)).includes(NO_SUCH_LISTING)) {
    return quoteFailed('no-price', `the BVB knows no listing ${canonicalSymbol}`)
  }

  if (rows.length === 0) {
    return quoteFailed('parse', 'the BVB response carried no labelled rows at all')
  }

  if (priceIndex === -1) {
    return quoteFailed(
      'no-price',
      `the BVB details page answered and named no instrument for ${canonicalSymbol}: no "Ultimul pret" row`,
    )
  }

  const raw = rows[priceIndex]?.value ?? ''
  const price = parseRomanianNumber(raw)

  if (!Number.isFinite(price) || price <= 0) {
    return quoteFailed('no-price', `BVB reported "${raw}" as the last price`)
  }

  const currencyResult = parseBvbCurrency(rows)

  if (!currencyResult.ok) {
    return quoteFailed(
      'unknown-currency',
      `BVB currency ${currencyResult.raw} is outside the supported currency vocabulary`,
    )
  }

  return quoteOk({
    symbol: canonicalSymbol,
    price,
    currency: currencyResult.currency,
    at: parseBvbTimestamp(rows, priceIndex, now),
  })
}

const fetchBvbQuote = async (symbol: string, signal?: AbortSignal): Promise<QuoteResult> => {
  const ticker = bvbTicker(symbol)

  if (ticker === undefined) {
    return quoteFailed('unsupported', `${symbol} is not a Bucharest listing`)
  }

  const response = await fetchText(bvbUrl(ticker), 'text/html', 'bvb.ro', QUOTE_TIMEOUT_MS, {
    signal,
    acceptLanguage: BVB_ACCEPT_LANGUAGE,
  })

  if (!response.ok) {
    return quoteFailed(response.kind, response.message, response.status)
  }

  return parseBvbDetails(symbol, response.body, new Date())
}

const bvbSource: QuoteSource = {
  id: 'scrape',
  supports: (symbol) => bvbTicker(symbol) !== undefined,
  fetchQuote: fetchBvbQuote,
}

export { bvbSource, bvbTicker, parseBvbDetails, parseRomanianNumber }
