import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SOURCE_CHAIN,
  type QuoteSource,
  quoteFailed,
  quoteOk,
  resolveInstrument,
  resolveQuote,
  sourcesFor,
} from '../src/quotes'

const AT = '2026-08-01T12:00:00.000Z'

describe('resolveInstrument', () => {
  it('routes gold spot symbols exclusively to gold-api with USD expectedCurrency', () => {
    for (const raw of ['XAU', 'XAUUSD', 'XAUUSD=X', ' xau ', 'xauusd=x']) {
      const resolved = resolveInstrument(raw)

      expect(resolved).toEqual({
        canonicalSymbol: raw.trim(),
        kind: 'gold-spot',
        allowedSources: ['gold-api'],
        expectedCurrency: 'USD',
      })
    }
  })

  it('routes GC=F as gold-future to yahoo then gold-api', () => {
    expect(resolveInstrument('GC=F')).toEqual({
      canonicalSymbol: 'GC=F',
      kind: 'gold-future',
      allowedSources: ['yahoo', 'gold-api'],
      expectedCurrency: 'USD',
    })
  })

  it('treats bare GOLD as a standard US equity rather than spot gold', () => {
    expect(resolveInstrument('GOLD')).toEqual({
      canonicalSymbol: 'GOLD',
      kind: 'equity',
      allowedSources: ['yahoo', 'cnbc'],
    })
  })

  it('routes BVB Fidelis government bonds exclusively to scrape', () => {
    for (const bond of ['R2808A.RO', 'R2808AE.RO', 'r2604ae.ro', 'R2710B.RO']) {
      expect(resolveInstrument(bond)).toEqual({
        canonicalSymbol: bond,
        kind: 'bvb-bond',
        allowedSources: ['scrape'],
      })
    }
  })

  it('routes non-bond BVB listings to yahoo then scrape', () => {
    for (const listing of ['TLV.RO', 'SNP.RO', 'EBS.RO', 'R123.RO']) {
      expect(resolveInstrument(listing)).toEqual({
        canonicalSymbol: listing,
        kind: 'bvb-equity',
        allowedSources: ['yahoo', 'scrape'],
      })
    }
  })

  it('routes crypto pairs exclusively to yahoo and extracts quote currency', () => {
    expect(resolveInstrument('BTC-USD')).toEqual({
      canonicalSymbol: 'BTC-USD',
      kind: 'crypto',
      allowedSources: ['yahoo'],
      expectedCurrency: 'USD',
    })
    expect(resolveInstrument('eth-eur')).toEqual({
      canonicalSymbol: 'eth-eur',
      kind: 'crypto',
      allowedSources: ['yahoo'],
      expectedCurrency: 'EUR',
    })
    expect(resolveInstrument('1INCH-RON')).toEqual({
      canonicalSymbol: '1INCH-RON',
      kind: 'crypto',
      allowedSources: ['yahoo'],
      expectedCurrency: 'RON',
    })
    expect(resolveInstrument('BTC-PLN')).toEqual({
      canonicalSymbol: 'BTC-PLN',
      kind: 'crypto',
      allowedSources: ['yahoo'],
      expectedCurrency: 'PLN',
    })
    expect(resolveInstrument('ETH-CZK')).toEqual({
      canonicalSymbol: 'ETH-CZK',
      kind: 'crypto',
      allowedSources: ['yahoo'],
      expectedCurrency: 'CZK',
    })
  })

  it('routes CNBC-supported equities to yahoo then cnbc and others to yahoo only', () => {
    for (const symbol of ['AAPL', 'BRK-B', 'VOD.L', 'ASML.AS', 'VOLV-B.ST', 'SAP.DE']) {
      expect(resolveInstrument(symbol)).toEqual({
        canonicalSymbol: symbol,
        kind: 'equity',
        allowedSources: ['yahoo', 'cnbc'],
      })
    }

    for (const symbol of ['OMV.VI', '^GSPC', 'EURUSD=X', 'INFY.NS', 'NPN.JO']) {
      expect(resolveInstrument(symbol)).toEqual({
        canonicalSymbol: symbol,
        kind: 'equity',
        allowedSources: ['yahoo'],
      })
    }
  })
})

describe('sourcesFor', () => {
  const ids = (symbol: string) => sourcesFor(symbol, DEFAULT_SOURCE_CHAIN).map((s) => s.id)

  it('enforces instrument routing rules on DEFAULT_SOURCE_CHAIN', () => {
    expect(ids('XAU')).toEqual(['gold-api'])
    expect(ids('XAUUSD')).toEqual(['gold-api'])
    expect(ids('XAUUSD=X')).toEqual(['gold-api'])
    expect(ids('GC=F')).toEqual(['yahoo', 'gold-api'])
    expect(ids('GOLD')).toEqual(['yahoo', 'cnbc'])
    expect(ids('R2808A.RO')).toEqual(['scrape'])
    expect(ids('R2808AE.RO')).toEqual(['scrape'])
    expect(ids('TLV.RO')).toEqual(['yahoo', 'scrape'])
    expect(ids('BTC-USD')).toEqual(['yahoo'])
    expect(ids('ETH-EUR')).toEqual(['yahoo'])
    expect(ids('AAPL')).toEqual(['yahoo', 'cnbc'])
    expect(ids('VOD.L')).toEqual(['yahoo', 'cnbc'])
    expect(ids('OMV.VI')).toEqual(['yahoo'])
    expect(ids('^GSPC')).toEqual(['yahoo'])
  })

  it('still enforces source.supports on top of allowedSources', () => {
    expect(ids('../etc/passwd')).toEqual([])
    expect(ids('AA PL')).toEqual([])
  })

  it('canonicalizes surrounding whitespace so trimmed symbols route through Yahoo', () => {
    expect(ids(' AAPL ')).toEqual(['yahoo', 'cnbc'])
    expect(ids('  BTC-USD  ')).toEqual(['yahoo'])
    expect(ids('  XAU  ')).toEqual(['gold-api'])
  })
})

describe('resolveQuote', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('converts unexpected provider throws into parse failures and continues the chain', async () => {
    const throwingYahoo: QuoteSource = {
      id: 'yahoo',
      supports: () => true,
      fetchQuote: () => {
        throw new RangeError('Invalid time value')
      },
    }
    const workingCnbc: QuoteSource = {
      id: 'cnbc',
      supports: () => true,
      fetchQuote: (symbol) =>
        Promise.resolve(quoteOk({ symbol, price: 210, currency: 'USD', at: AT })),
    }

    const outcome = await resolveQuote('AAPL', [throwingYahoo, workingCnbc])

    expect(outcome.source).toBe('cnbc')
    expect(outcome.quote?.price).toBe(210)
    expect(outcome.attempts).toEqual([
      {
        source: 'yahoo',
        ok: false,
        message: 'parse: Invalid time value',
        kind: 'parse',
        status: null,
      },
      {
        source: 'cnbc',
        ok: true,
        message: `210 USD at ${AT}`,
        kind: null,
        status: null,
      },
    ])
  })

  it('forwards AbortSignal and stops before calling later sources once aborted', async () => {
    const controller = new AbortController()
    const receivedSignals: (AbortSignal | undefined)[] = []
    let cnbcCalled = false

    const yahooStub: QuoteSource = {
      id: 'yahoo',
      supports: () => true,
      fetchQuote: (_symbol, signal) => {
        receivedSignals.push(signal)
        controller.abort(new Error('budget exhausted'))
        return Promise.resolve(quoteFailed('network', 'budget exhausted'))
      },
    }
    const cnbcStub: QuoteSource = {
      id: 'cnbc',
      supports: () => true,
      fetchQuote: () => {
        cnbcCalled = true
        return Promise.resolve(quoteOk({ symbol: 'AAPL', price: 1, currency: 'USD', at: AT }))
      },
    }

    const outcome = await resolveQuote('AAPL', [yahooStub, cnbcStub], controller.signal)

    expect(receivedSignals).toEqual([controller.signal])
    expect(cnbcCalled).toBe(false)
    expect(outcome.quote).toBeNull()
    expect(outcome.attempts[0]?.kind).toBe('network')
    expect(outcome.attempts[1]?.kind).toBe('network')
  })

  it('records a network failure without calling any source if signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort(new Error('already cancelled'))
    const fetchQuote = vi.fn(() =>
      Promise.resolve(quoteOk({ symbol: 'AAPL', price: 1, currency: 'USD', at: AT })),
    )
    const yahooStub: QuoteSource = { id: 'yahoo', supports: () => true, fetchQuote }

    const outcome = await resolveQuote('AAPL', [yahooStub], controller.signal)

    expect(fetchQuote).not.toHaveBeenCalled()
    expect(outcome.quote).toBeNull()
    expect(outcome.attempts).toEqual([
      {
        source: 'yahoo',
        ok: false,
        message: 'network: already cancelled',
        kind: 'network',
        status: null,
      },
    ])
  })

  it('canonicalizes surrounding whitespace in resolveQuote so Yahoo runs and outcome.symbol matches quote.symbol', async () => {
    const seenSymbols: string[] = []
    const yahooStub: QuoteSource = {
      id: 'yahoo',
      supports: (symbol) => symbol === 'AAPL',
      fetchQuote: (symbol) => {
        seenSymbols.push(symbol)
        return Promise.resolve(quoteOk({ symbol, price: 215, currency: 'USD', at: AT }))
      },
    }
    const cnbcStub: QuoteSource = {
      id: 'cnbc',
      supports: () => true,
      fetchQuote: () =>
        Promise.resolve(quoteOk({ symbol: 'AAPL', price: 999, currency: 'USD', at: AT })),
    }

    const outcome = await resolveQuote(' AAPL ', [yahooStub, cnbcStub])

    expect(seenSymbols).toEqual(['AAPL'])
    expect(outcome.source).toBe('yahoo')
    expect(outcome.symbol).toBe('AAPL')
    expect(outcome.quote?.symbol).toBe('AAPL')
  })
})
