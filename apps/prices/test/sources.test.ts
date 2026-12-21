import { normalizeMinorUnits, toCurrencyCode } from '@portfolio/shared'
import {
  cnbcSymbolFor,
  cnbcUrl,
  parseBvbDetails,
  parseCnbcQuote,
  parseGoldApiPrice,
  parseRomanianNumber,
  parseYahooChart,
} from '@portfolio/shared/quotes'
import { describe, expect, it } from 'vitest'
import { expectFailure, expectQuote } from './expect'
import { BVB_TLV_DETAILS_FRAGMENT } from './fixtures/bvb'
import { CNBC_QUOTE_FIXTURES, cnbcBody } from './fixtures/cnbc'
import { YAHOO_CHART_FIXTURES } from './fixtures/yahoo'

const NOW = new Date('2026-08-01T01:00:00.000Z')

describe('normalizeMinorUnits', () => {
  it('divides pence into pounds', () => {
    const normalized = normalizeMinorUnits(117.85, 'GBp')

    expect(normalized.currency).toBe('GBP')
    expect(normalized.amount).toBeCloseTo(1.1785, 6)
  })

  it('treats GBX the same way', () => {
    expect(normalizeMinorUnits(200, 'GBX')).toEqual({ amount: 2, currency: 'GBP' })
  })

  it('maps South African cents onto rand', () => {
    expect(normalizeMinorUnits(5000, 'ZAc')).toEqual({ amount: 50, currency: 'ZAR' })
  })

  it('does not divide an unmapped two-letter-plus-lowercase code generically', () => {
    expect(normalizeMinorUnits(250, 'XXc')).toEqual({ amount: 250, currency: 'XXC' })
  })

  it('leaves an ordinary major unit alone', () => {
    expect(normalizeMinorUnits(308.91, 'usd')).toEqual({ amount: 308.91, currency: 'USD' })
  })
})

describe('toCurrencyCode', () => {
  it('accepts a code in the shared vocabulary', () => {
    expect(toCurrencyCode('ron')).toBe('RON')
  })

  it('rejects anything outside it', () => {
    expect(toCurrencyCode('ZAR')).toBeUndefined()
    expect(toCurrencyCode(undefined)).toBeUndefined()
  })
})

describe('cnbcSymbolFor', () => {
  it('keeps a bare US ticker as it is', () => {
    expect(cnbcSymbolFor('AAPL')).toBe('AAPL')
  })

  it('translates yahoo exchange suffixes into cnbc country suffixes', () => {
    expect(cnbcSymbolFor('VOD.L')).toBe('VOD-GB')
    expect(cnbcSymbolFor('ASML.AS')).toBe('ASML-NL')
    expect(cnbcSymbolFor('SAP.DE')).toBe('SAP-DE')
    expect(cnbcSymbolFor('RYA.IR')).toBe('RYA-IE')
  })

  it('writes a share class with a dot, the way cnbc names it', () => {
    expect(cnbcSymbolFor('BRK-B')).toBe('BRK.B')
    expect(cnbcSymbolFor('VOLV-B.ST')).toBe('VOLV.B-SE')
  })

  it('claims no Bucharest listing, future or index', () => {
    expect(cnbcSymbolFor('TLV.RO')).toBeUndefined()
    expect(cnbcSymbolFor('GC=F')).toBeUndefined()
    expect(cnbcSymbolFor('^GSPC')).toBeUndefined()
    expect(cnbcSymbolFor('OMV.VI')).toBeUndefined()
  })

  it('builds the extended quote query', () => {
    expect(cnbcUrl('VOLV.B-SE')).toBe(
      'https://quote.cnbc.com/quote-html-webservice/quote.htm?symbols=VOLV.B-SE&requestMethod=extended&noform=1&partnerId=2&fund=1&exthrs=1&output=json',
    )
  })
})

describe('parseCnbcQuote', () => {
  it('reads the regular-session last price and its trade time', () => {
    expect(expectQuote(parseCnbcQuote('AAPL', CNBC_QUOTE_FIXTURES.aapl))).toEqual({
      symbol: 'AAPL',
      price: 343.46,
      currency: 'USD',
      at: '2026-10-16T20:00:00.000Z',
    })
  })

  it('divides London pence into pounds', () => {
    expect(expectQuote(parseCnbcQuote('VOD.L', CNBC_QUOTE_FIXTURES.vodGb))).toEqual({
      symbol: 'VOD.L',
      price: 1.2205,
      currency: 'GBP',
      at: '2026-10-16T15:59:21.000Z',
    })
  })

  it('reports a symbol cnbc does not know as no-price', () => {
    const failure = expectFailure(parseCnbcQuote('NOPEXYZ', CNBC_QUOTE_FIXTURES.unknown))

    expect(failure).toEqual({
      kind: 'no-price',
      message: 'cnbc has no quote for NOPEXYZ (code 1)',
      status: null,
    })
  })

  it('reports a body that is not the quote envelope as a parse failure', () => {
    expect(expectFailure(parseCnbcQuote('AAPL', undefined)).kind).toBe('parse')
    expect(expectFailure(parseCnbcQuote('AAPL', { QuickQuoteResult: {} })).kind).toBe('parse')
  })

  it('parses strictly grouped thousands prices and rejects malformed, zero or blank last prices', () => {
    const quoted = (last: string) =>
      cnbcBody({
        symbol: 'ASML-NL',
        code: '0',
        last,
        currencyCode: 'EUR',
        reg_last_time: '2026-10-16T17:37:55.000+0200',
      })

    expect(expectQuote(parseCnbcQuote('ASML.AS', quoted('1,477.20'))).price).toBe(1477.2)
    expect(expectFailure(parseCnbcQuote('ASML.AS', quoted('1,47.20'))).kind).toBe('parse')
    expect(expectFailure(parseCnbcQuote('ASML.AS', quoted('0.00'))).kind).toBe('no-price')
    expect(expectFailure(parseCnbcQuote('ASML.AS', quoted(''))).kind).toBe('no-price')
  })

  it('refuses a quote without a readable trade time rather than stamping it now', () => {
    const body = cnbcBody({ symbol: 'AAPL', code: '0', last: '343.46', currencyCode: 'USD' })

    expect(expectFailure(parseCnbcQuote('AAPL', body)).kind).toBe('parse')
  })

  it('refuses a currency outside the vocabulary', () => {
    const body = cnbcBody({
      symbol: 'NPN-ZA',
      code: '0',
      last: '4200.00',
      currencyCode: 'ZAc',
      reg_last_time: '2026-10-16T17:00:00.000+0200',
    })

    expect(expectFailure(parseCnbcQuote('NPN.JO', body)).kind).toBe('unknown-currency')
  })
})

describe('the LSE minor unit, across both sources', () => {
  it('has cnbc and yahoo agree on the same VOD.L close', () => {
    const fromCnbc = expectQuote(parseCnbcQuote('VOD.L', CNBC_QUOTE_FIXTURES.vodGb))
    const fromYahoo = expectQuote(parseYahooChart('VOD.L', YAHOO_CHART_FIXTURES.vodLOct16, NOW))

    expect(fromCnbc.currency).toBe(fromYahoo.currency)
    expect(Math.abs(fromCnbc.price - fromYahoo.price) / fromYahoo.price).toBeLessThan(0.01)
  })
})

describe('parseGoldApiPrice', () => {
  it('reads the spot price and its own timestamp', () => {
    const payload = {
      currency: 'USD',
      price: 4043.699_951,
      symbol: 'XAU',
      updatedAt: '2026-08-01T01:18:46Z',
    }
    const quote = expectQuote(parseGoldApiPrice('GC=F', payload, NOW))

    expect(quote.price).toBeCloseTo(4043.7, 3)
    expect(quote.currency).toBe('USD')
    expect(quote.at).toBe('2026-08-01T01:18:46.000Z')
  })

  it('falls back to the run clock when the timestamp is unreadable', () => {
    const payload = { currency: 'USD', price: 4000, updatedAt: 'not a date' }

    expect(expectQuote(parseGoldApiPrice('XAU', payload, NOW)).at).toBe(NOW.toISOString())
  })

  it('reports a payload with no price', () => {
    expect(expectFailure(parseGoldApiPrice('XAU', { currency: 'USD' }, NOW)).kind).toBe('no-price')
  })
})

describe('parseRomanianNumber', () => {
  it('reads a comma decimal separator with dotted thousands', () => {
    expect(parseRomanianNumber('36,9000')).toBe(36.9)
    expect(parseRomanianNumber('1.234,56')).toBe(1234.56)
  })
})

describe('parseBvbDetails', () => {
  it('extracts the last traded price and its Bucharest timestamp', () => {
    const quote = expectQuote(parseBvbDetails('TLV.RO', BVB_TLV_DETAILS_FRAGMENT, NOW))

    expect(quote).toEqual({
      symbol: 'TLV.RO',
      price: 36.9,
      currency: 'RON',
      at: '2026-07-31T14:53:00.000Z',
    })
  })

  it('reads a body carrying no rows at all as unreadable, not as a verdict', () => {
    expect(
      expectFailure(parseBvbDetails('TLV.RO', '<html><body>nothing</body></html>', NOW)).kind,
    ).toBe('parse')
  })

  it('reads a details page that names no instrument as no-price, so a bad .RO is refused', () => {
    const answered =
      '<table><tr><td>Simbol</td><td>NOPE</td></tr><tr><td>Piata</td><td>REGS</td></tr></table>'

    expect(expectFailure(parseBvbDetails('NOPE.RO', answered, NOW)).kind).toBe('no-price')
  })
})
