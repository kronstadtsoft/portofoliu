import { toCurrencyCode } from '../currencies'
import type { CurrencyCode, PriceSource } from '../types'

type InstrumentKind = 'gold-spot' | 'gold-future' | 'bvb-bond' | 'bvb-equity' | 'crypto' | 'equity'

interface ResolvedInstrument {
  readonly canonicalSymbol: string
  readonly kind: InstrumentKind
  readonly allowedSources: readonly PriceSource[]
  readonly expectedCurrency?: CurrencyCode
}

const GOLD_SPOT_SYMBOLS: ReadonlySet<string> = new Set(['XAU', 'XAUUSD', 'XAUUSD=X'])

const GOLD_FUTURE_SYMBOLS: ReadonlySet<string> = new Set(['GC=F'])

const GOLD_API_SYMBOLS: readonly string[] = ['GC=F', 'XAU', 'XAUUSD', 'XAUUSD=X']

const BVB_BOND_SHAPE = /^R\d{4}[A-Z]{1,2}\.RO$/

const CRYPTO_PAIR_SHAPE = /^[A-Z0-9]{2,10}-([A-Z]{3})$/i

const CNBC_COUNTRIES: Readonly<Record<string, string>> = {
  L: 'GB',
  DE: 'DE',
  AS: 'NL',
  PA: 'FR',
  MI: 'IT',
  MC: 'ES',
  SW: 'CH',
  BR: 'BE',
  LS: 'PT',
  IR: 'IE',
  HE: 'FI',
  ST: 'SE',
  OL: 'NO',
  TO: 'CA',
  AX: 'AU',
}

const CNBC_EQUITY_SHAPE = /^([A-Z0-9]+(?:-[A-Z0-9]+)?)(?:\.([A-Z]{1,2}))?$/

const isGoldSpotSymbol = (symbol: string): boolean =>
  GOLD_SPOT_SYMBOLS.has(symbol.trim().toUpperCase())

const isGoldFutureSymbol = (symbol: string): boolean =>
  GOLD_FUTURE_SYMBOLS.has(symbol.trim().toUpperCase())

const cryptoQuoteCurrency = (symbol: string): CurrencyCode | undefined => {
  const match = CRYPTO_PAIR_SHAPE.exec(symbol.trim())

  return match === null ? undefined : toCurrencyCode(match[1])
}

const isCryptoPairSymbol = (symbol: string): boolean => cryptoQuoteCurrency(symbol) !== undefined

const cnbcSymbolFor = (symbol: string): string | undefined => {
  const normalized = symbol.trim().toUpperCase()

  if (GOLD_SPOT_SYMBOLS.has(normalized) || isCryptoPairSymbol(normalized)) {
    return undefined
  }

  const match = CNBC_EQUITY_SHAPE.exec(normalized)

  if (match === null) {
    return undefined
  }

  const [, root = '', suffix] = match
  const cnbcRoot = root.replace('-', '.')

  if (suffix === undefined) {
    return cnbcRoot
  }

  const country = CNBC_COUNTRIES[suffix]

  return country === undefined ? undefined : `${cnbcRoot}-${country}`
}

const resolveInstrument = (rawSymbol: string): ResolvedInstrument => {
  const canonicalSymbol = rawSymbol.trim()
  const upper = canonicalSymbol.toUpperCase()

  if (GOLD_SPOT_SYMBOLS.has(upper)) {
    return {
      canonicalSymbol,
      kind: 'gold-spot',
      allowedSources: ['gold-api'],
      expectedCurrency: 'USD',
    }
  }

  if (GOLD_FUTURE_SYMBOLS.has(upper)) {
    return {
      canonicalSymbol,
      kind: 'gold-future',
      allowedSources: ['yahoo', 'gold-api'],
      expectedCurrency: 'USD',
    }
  }

  if (BVB_BOND_SHAPE.test(upper)) {
    return {
      canonicalSymbol,
      kind: 'bvb-bond',
      allowedSources: ['scrape'],
    }
  }

  if (upper.endsWith('.RO')) {
    return {
      canonicalSymbol,
      kind: 'bvb-equity',
      allowedSources: ['yahoo', 'scrape'],
    }
  }

  const cryptoCurrency = cryptoQuoteCurrency(upper)

  if (cryptoCurrency !== undefined) {
    return {
      canonicalSymbol,
      kind: 'crypto',
      allowedSources: ['yahoo'],
      expectedCurrency: cryptoCurrency,
    }
  }

  return {
    canonicalSymbol,
    kind: 'equity',
    allowedSources: cnbcSymbolFor(canonicalSymbol) !== undefined ? ['yahoo', 'cnbc'] : ['yahoo'],
  }
}

export type { InstrumentKind, ResolvedInstrument }
export {
  CNBC_COUNTRIES,
  cnbcSymbolFor,
  GOLD_API_SYMBOLS,
  isCryptoPairSymbol,
  isGoldFutureSymbol,
  isGoldSpotSymbol,
  resolveInstrument,
}
