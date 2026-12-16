import { describe, expect, it, vi } from 'vitest'
import { isSafeQuoteSymbol, yahooChartUrl, yahooSource } from '../src/quotes/yahoo'

describe('isSafeQuoteSymbol', () => {
  it('accepts standard equity, exchange, index, futures and 24-character symbols', () => {
    for (const symbol of ['AAPL', 'TLV.RO', 'BRK-B', 'GC=F', '^GSPC', 'A_B', 'A'.repeat(24)]) {
      expect(isSafeQuoteSymbol(symbol), symbol).toBe(true)
      expect(yahooSource.supports(symbol), symbol).toBe(true)
    }
  })

  it('rejects path traversal sequences containing ..', () => {
    for (const symbol of ['..', 'A..B', '..A', 'A..', '...']) {
      expect(isSafeQuoteSymbol(symbol), symbol).toBe(false)
      expect(yahooSource.supports(symbol), symbol).toBe(false)
    }
  })

  it('rejects empty symbols and symbols longer than 24 characters', () => {
    expect(isSafeQuoteSymbol('')).toBe(false)
    expect(isSafeQuoteSymbol('A'.repeat(25))).toBe(false)
    expect(isSafeQuoteSymbol('A'.repeat(100))).toBe(false)
  })

  it('rejects symbols containing path, query, fragment or whitespace characters', () => {
    for (const symbol of [
      '../etc/passwd',
      'AAPL/extra',
      'AAPL?interval=1m',
      'AAPL#frag',
      'AAPL%2F..',
      'AAPL&foo=1',
      'AAPL ',
      ' AAPL',
      'AAPL\n',
    ]) {
      expect(isSafeQuoteSymbol(symbol), symbol).toBe(false)
      expect(yahooSource.supports(symbol), symbol).toBe(false)
    }
  })
})

describe('yahooChartUrl', () => {
  it('URL-encodes the symbol path segment', () => {
    expect(yahooChartUrl('AAPL')).toBe(
      'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1d&range=1d',
    )
    expect(yahooChartUrl('GC=F')).toBe(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?interval=1d&range=1d',
    )
    expect(yahooChartUrl('^GSPC')).toBe(
      'https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=1d&range=1d',
    )
    expect(yahooChartUrl('a/b?c=1#d')).toBe(
      'https://query1.finance.yahoo.com/v8/finance/chart/a%2Fb%3Fc%3D1%23d?interval=1d&range=1d',
    )
  })
})

describe('yahooSource.fetchQuote', () => {
  it('rejects unsafe symbols without issuing any network fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    try {
      for (const bad of ['..', 'A..B', 'A'.repeat(25), 'AAPL?x=1']) {
        const result = await yahooSource.fetchQuote(bad)

        expect(result.ok).toBe(false)
        if (!result.ok) {
          expect(result.failure.kind).toBe('unsupported')
        }
      }
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })
})
