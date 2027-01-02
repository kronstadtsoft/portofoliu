import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchText, isTimeout } from '../src/http'
import {
  bvbSource,
  type ChainOutcome,
  cnbcSource,
  cnbcSymbolFor,
  goldApiSource,
  isUnsupportedCurrencyOutcome,
  parseBvbDetails,
  parseCnbcQuote,
  parseGoldApiPrice,
  type QuoteSource,
  quoteOk,
  resolveQuote,
  unknownSymbolMessage,
  unsupportedCurrencyMessage,
  verdictFor,
} from '../src/quotes'

const NOW = new Date('2026-08-01T12:00:00.000Z')

const cnbcBody = (quote: Record<string, string>) => ({
  ExtendedQuoteResult: { ExtendedQuote: { QuickQuote: [quote] } },
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// A provider wraps the caller's signal in its own timeout, so the test aborts the caller's and
// looks at what the request was given. `fetch` failing is an answer to a provider, so nothing
// checked inside the stub could fail a test.
const abortReaches = async (source: QuoteSource, symbol: string): Promise<boolean> => {
  const controller = new AbortController()
  const seen: (AbortSignal | null | undefined)[] = []
  vi.stubGlobal('fetch', (_url: unknown, init?: RequestInit) => {
    seen.push(init?.signal)
    return Promise.reject(new Error('no answer'))
  })

  await source.fetchQuote(symbol, controller.signal)
  const before = seen.map((signal) => signal?.aborted)
  controller.abort()

  return before[0] === false && seen[0]?.aborted === true
}

describe('http helpers', () => {
  it('recognises TimeoutError on both DOMException and Error instances', () => {
    expect(isTimeout(new DOMException('timed out', 'TimeoutError'))).toBe(true)

    const error = new Error('timed out')
    error.name = 'TimeoutError'
    expect(isTimeout(error)).toBe(true)

    expect(isTimeout(new DOMException('aborted', 'AbortError'))).toBe(false)
    expect(isTimeout(new Error('other'))).toBe(false)
    expect(isTimeout('TimeoutError')).toBe(false)
  })

  it('forwards custom acceptLanguage and caller AbortSignal to fetch', async () => {
    const controller = new AbortController()
    let seenHeaders: HeadersInit | undefined
    let seenSignal: AbortSignal | null | undefined

    vi.stubGlobal('fetch', (_url: unknown, init?: RequestInit) => {
      seenHeaders = init?.headers
      seenSignal = init?.signal
      return Promise.resolve(new Response('ok', { status: 200 }))
    })

    const result = await fetchText('https://example.invalid', 'text/html', 'example', 4000, {
      signal: controller.signal,
      acceptLanguage: 'ro-RO,ro;q=0.9',
    })

    expect(result).toEqual({ ok: true, body: 'ok' })
    expect(seenHeaders).toMatchObject({ 'accept-language': 'ro-RO,ro;q=0.9' })
    expect(seenSignal?.aborted).toBe(false)
    controller.abort()
    expect(seenSignal?.aborted).toBe(true)
  })

  it('aborts promptly when the external signal aborts', async () => {
    const controller = new AbortController()

    vi.stubGlobal(
      'fetch',
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason)
          })
        }),
    )

    const promise = fetchText('https://example.invalid', 'application/json', 'example', 10_000, {
      signal: controller.signal,
    })
    controller.abort(new Error('caller cancelled'))

    const result = await promise

    expect(result).toEqual({
      ok: false,
      kind: 'network',
      message: 'caller cancelled',
      status: null,
    })
  })

  it('cancels the response body on non-OK HTTP responses without reading full text', async () => {
    const cancel = vi.fn(() => Promise.resolve())
    const text = vi.fn(() => Promise.resolve('huge error body'))

    vi.stubGlobal('fetch', () =>
      Promise.resolve({
        ok: false,
        status: 503,
        body: { cancel },
        text,
      } as unknown as Response),
    )

    const result = await fetchText('https://example.invalid', 'application/json', 'upstream', 4000)

    expect(cancel).toHaveBeenCalledTimes(1)
    expect(text).not.toHaveBeenCalled()
    expect(result).toEqual({
      ok: false,
      kind: 'http',
      message: 'upstream answered 503',
      status: 503,
    })
  })
})

describe('cnbc provider', () => {
  it('rejects gold spot and crypto pairs while accepting equities', () => {
    expect(cnbcSymbolFor('XAU')).toBeUndefined()
    expect(cnbcSymbolFor('XAUUSD')).toBeUndefined()
    expect(cnbcSymbolFor('XAUUSD=X')).toBeUndefined()
    expect(cnbcSymbolFor('BTC-USD')).toBeUndefined()
    expect(cnbcSymbolFor('ETH-EUR')).toBeUndefined()

    expect(cnbcSymbolFor('AAPL')).toBe('AAPL')
    expect(cnbcSymbolFor('GOLD')).toBe('GOLD')
    expect(cnbcSymbolFor('BRK-B')).toBe('BRK.B')
    expect(cnbcSymbolFor('IEAG.AS')).toBe('IEAG-NL')
  })

  it('parses strict thousands-comma numbers and rejects malformed numbers', () => {
    const quoted = (last: string) =>
      cnbcBody({
        symbol: 'ASML-NL',
        code: '0',
        last,
        currencyCode: 'EUR',
        reg_last_time: '2026-10-16T17:37:55.000+0200',
      })

    const grouped = parseCnbcQuote('ASML.AS', quoted('1,322.60'))
    expect(grouped.ok && grouped.quote.price).toBe(1322.6)

    const millions = parseCnbcQuote('ASML.AS', quoted('1,234,567.89'))
    expect(millions.ok && millions.quote.price).toBe(1_234_567.89)

    const plain = parseCnbcQuote('ASML.AS', quoted('12345.5'))
    expect(plain.ok && plain.quote.price).toBe(12_345.5)

    for (const bad of ['1,23', 'N/A', '12,34.5', ',100', '100,', '1.2.3', '-5.00']) {
      const result = parseCnbcQuote('ASML.AS', quoted(bad))
      expect(result.ok, bad).toBe(false)
      if (!result.ok) {
        expect(result.failure.kind, bad).toBe('parse')
      }
    }

    const zero = parseCnbcQuote('ASML.AS', quoted('0.00'))
    expect(zero.ok).toBe(false)
    if (!zero.ok) {
      expect(zero.failure.kind).toBe('no-price')
    }
  })

  it('verifies returned symbol identity and rejects wrong instruments', () => {
    const mismatch = parseCnbcQuote(
      'IEAG.AS',
      cnbcBody({
        symbol: 'IEAG',
        altSymbol: 'IEAG.O',
        code: '0',
        last: '50.00',
        currencyCode: 'USD',
        reg_last_time: '2026-10-16T17:37:55.000+0200',
      }),
    )
    expect(mismatch.ok).toBe(false)
    if (!mismatch.ok) {
      expect(mismatch.failure.kind).toBe('no-price')
    }

    const wrong = parseCnbcQuote(
      'AAPL',
      cnbcBody({
        symbol: 'WRONG',
        code: '0',
        last: '100.00',
        currencyCode: 'USD',
        reg_last_time: '2026-10-16T16:00:00.000-0400',
      }),
    )
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) {
      expect(wrong.failure.kind).toBe('no-price')
    }

    const caseInsensitive = parseCnbcQuote(
      'VOD.L',
      cnbcBody({
        symbol: 'vod-gb',
        altSymbol: 'VOD.L',
        code: '0',
        last: '122.05',
        currencyCode: 'GBp',
        reg_last_time: '2026-10-16T16:59:21.000+0100',
      }),
    )
    expect(caseInsensitive.ok && caseInsensitive.quote.price).toBeCloseTo(1.2205, 6)
  })

  it('gives up its request when the caller aborts', async () => {
    expect(await abortReaches(cnbcSource, 'AAPL')).toBe(true)
  })
})

describe('bvb provider', () => {
  const bvbHtml = (extraRows: string) => `
    <table>
      ${extraRows}
      <tr><td>Ultimul pret</td><td>101,2500</td></tr>
      <tr><td>Data/ora</td><td>31.07.2026 17:53:00</td></tr>
    </table>
  `

  it('parses EUR, USD, and RON currencies from Moneda / Currency rows', () => {
    const eur = parseBvbDetails('R2808AE.RO', bvbHtml('<tr><td>Monedă</td><td>EUR</td></tr>'), NOW)
    expect(eur.ok && eur.quote.currency).toBe('EUR')
    expect(eur.ok && eur.quote.price).toBe(101.25)

    const usd = parseBvbDetails('TEST.RO', bvbHtml('<tr><td>Currency</td><td>USD</td></tr>'), NOW)
    expect(usd.ok && usd.quote.currency).toBe('USD')

    const tradingCurrency = parseBvbDetails(
      'R2808A.RO',
      bvbHtml('<tr><td>Moneda de tranzactionare</td><td>RON</td></tr>'),
      NOW,
    )
    expect(tradingCurrency.ok && tradingCurrency.quote.currency).toBe('RON')
  })

  it('falls back to RON when no currency row is present or the cell is blank', () => {
    const noRow = parseBvbDetails('TLV.RO', bvbHtml(''), NOW)
    expect(noRow.ok && noRow.quote.currency).toBe('RON')

    const blankRow = parseBvbDetails(
      'TLV.RO',
      bvbHtml('<tr><td>Moneda</td><td>&nbsp;</td></tr>'),
      NOW,
    )
    expect(blankRow.ok && blankRow.quote.currency).toBe('RON')
  })

  it('returns unknown-currency when the currency row names an unsupported currency', () => {
    const unsupported = parseBvbDetails(
      'TEST.RO',
      bvbHtml('<tr><td>Moneda</td><td>BGN</td></tr>'),
      NOW,
    )

    expect(unsupported.ok).toBe(false)
    if (!unsupported.ok) {
      expect(unsupported.failure.kind).toBe('unknown-currency')
    }
  })

  it('tells a symbol that is not listed from a page it cannot read', () => {
    const kindOf = (html: string) => {
      const result = parseBvbDetails('ZZZQX.RO', html, NOW)
      return result.ok ? null : result.failure.kind
    }
    expect(kindOf('<h2>Detalii emisiune</h2><span>Cerere invalida.</span>')).toBe('no-price')
    expect(kindOf('<p>Site în mentenanță</p>')).toBe('parse')
  })

  it('gives up its request when the caller aborts', async () => {
    expect(await abortReaches(bvbSource, 'TLV.RO')).toBe(true)
  })

  it('sends Romanian Accept-Language header', async () => {
    let seenHeaders: HeadersInit | undefined

    vi.stubGlobal('fetch', (_url: unknown, init?: RequestInit) => {
      seenHeaders = init?.headers
      return Promise.resolve(
        new Response(bvbHtml('<tr><td>Moneda</td><td>EUR</td></tr>'), { status: 200 }),
      )
    })

    const result = await bvbSource.fetchQuote('R2808AE.RO')

    expect(result.ok && result.quote.currency).toBe('EUR')
    expect(seenHeaders).toMatchObject({ 'accept-language': 'ro-RO,ro;q=0.9' })
  })
})

describe('gold-api provider', () => {
  it('supports gold spot and GC=F but no longer claims bare GOLD', () => {
    expect(goldApiSource.supports('XAU')).toBe(true)
    expect(goldApiSource.supports('XAUUSD')).toBe(true)
    expect(goldApiSource.supports('XAUUSD=X')).toBe(true)
    expect(goldApiSource.supports('GC=F')).toBe(true)
    expect(goldApiSource.supports('GOLD')).toBe(false)
    expect(goldApiSource.supports('AAPL')).toBe(false)
  })

  it('rejects zero and negative prices as no-price', () => {
    for (const price of [0, -100]) {
      const result = parseGoldApiPrice('XAU', { price, currency: 'USD' }, NOW)
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.failure.kind).toBe('no-price')
      }
    }
  })

  it('gives up its request when the caller aborts', async () => {
    expect(await abortReaches(goldApiSource, 'XAU')).toBe(true)
  })
})

describe('validate outcomes', () => {
  it('distinguishes unsupported currency from unknown symbol while preserving verdict', () => {
    const outcome: ChainOutcome = {
      symbol: 'INFY.NS',
      quote: null,
      source: null,
      attempts: [
        {
          source: 'yahoo',
          ok: false,
          message:
            'unknown-currency: meta.currency KZT is outside the supported currency vocabulary',
          kind: 'unknown-currency',
          status: null,
        },
      ],
    }

    expect(verdictFor(outcome)).toBe('unknown')
    expect(isUnsupportedCurrencyOutcome(outcome)).toBe(true)
    expect(unknownSymbolMessage('INFY.NS', outcome)).toBe(
      unsupportedCurrencyMessage('INFY.NS', outcome),
    )
    expect(unknownSymbolMessage('INFY.NS', outcome)).toContain('currency')
    expect(unknownSymbolMessage('INFY.NS', outcome)).not.toContain('No price source recognises')
  })

  it('treats unknown-currency paired with unsupported as an unsupported currency outcome', () => {
    const outcome: ChainOutcome = {
      symbol: 'NPN.JO',
      quote: null,
      source: null,
      attempts: [
        {
          source: 'yahoo',
          ok: false,
          message: 'unknown-currency: ZAR unsupported',
          kind: 'unknown-currency',
          status: null,
        },
        {
          source: 'cnbc',
          ok: false,
          message: 'unsupported: cnbc has no market mapping',
          kind: 'unsupported',
          status: null,
        },
      ],
    }

    expect(isUnsupportedCurrencyOutcome(outcome)).toBe(true)
    expect(unknownSymbolMessage('NPN.JO', outcome)).toContain('currency')
  })

  it('keeps the unknown symbol message for missing symbols and unreachable for empty attempts', () => {
    const missing: ChainOutcome = {
      symbol: 'NOPE',
      quote: null,
      source: null,
      attempts: [
        {
          source: 'yahoo',
          ok: false,
          message: 'no-price: Not Found',
          kind: 'no-price',
          status: null,
        },
      ],
    }

    expect(isUnsupportedCurrencyOutcome(missing)).toBe(false)
    expect(verdictFor(missing)).toBe('unknown')
    expect(unknownSymbolMessage('NOPE', missing)).toContain('No price source recognises')

    expect(verdictFor({ symbol: 'AAPL', quote: null, source: null, attempts: [] })).toBe(
      'unreachable',
    )
  })
})

describe('expectedCurrency enforcement in resolveQuote', () => {
  const AT = '2026-08-01T12:00:00.000Z'

  it('rejects a mismatched currency for GC=F as unknown-currency and falls through to gold-api', async () => {
    const yahooWrongCurrency: QuoteSource = {
      id: 'yahoo',
      supports: () => true,
      fetchQuote: (symbol) =>
        Promise.resolve(quoteOk({ symbol, price: 2500, currency: 'EUR', at: AT })),
    }
    const goldApiUsd: QuoteSource = {
      id: 'gold-api',
      supports: () => true,
      fetchQuote: (symbol) =>
        Promise.resolve(quoteOk({ symbol, price: 2700, currency: 'USD', at: AT })),
    }

    const outcome = await resolveQuote('GC=F', [yahooWrongCurrency, goldApiUsd])

    expect(outcome.source).toBe('gold-api')
    expect(outcome.quote).toEqual({ symbol: 'GC=F', price: 2700, currency: 'USD', at: AT })
    expect(outcome.attempts).toEqual([
      {
        source: 'yahoo',
        ok: false,
        message: 'unknown-currency: yahoo returned EUR, expected USD for GC=F',
        kind: 'unknown-currency',
        status: null,
      },
      {
        source: 'gold-api',
        ok: true,
        message: `2700 USD at ${AT}`,
        kind: null,
        status: null,
      },
    ])
  })

  it('rejects a mismatched currency for crypto pairs and gold spot without accepting the quote', async () => {
    const yahooEurForBtcUsd: QuoteSource = {
      id: 'yahoo',
      supports: () => true,
      fetchQuote: (symbol) =>
        Promise.resolve(quoteOk({ symbol, price: 60_000, currency: 'EUR', at: AT })),
    }
    const cryptoOutcome = await resolveQuote('BTC-USD', [yahooEurForBtcUsd])

    expect(cryptoOutcome.quote).toBeNull()
    expect(cryptoOutcome.source).toBeNull()
    expect(cryptoOutcome.attempts[0]).toEqual({
      source: 'yahoo',
      ok: false,
      message: 'unknown-currency: yahoo returned EUR, expected USD for BTC-USD',
      kind: 'unknown-currency',
      status: null,
    })

    const goldApiCad: QuoteSource = {
      id: 'gold-api',
      supports: () => true,
      fetchQuote: (symbol) =>
        Promise.resolve(quoteOk({ symbol, price: 3700, currency: 'CAD', at: AT })),
    }
    const goldOutcome = await resolveQuote('XAU', [goldApiCad])

    expect(goldOutcome.quote).toBeNull()
    expect(goldOutcome.attempts[0]?.kind).toBe('unknown-currency')
    expect(goldOutcome.attempts[0]?.message).toContain('expected USD for XAU')
  })
})
