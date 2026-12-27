import { describe, expect, it, vi } from 'vitest'
import { isSafeQuoteSymbol } from '../src/quotes/symbol'
import { parseYahooChart, yahooChartUrl, yahooSource } from '../src/quotes/yahoo'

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
      'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1d&range=1mo&events=div%7Csplit',
    )
    expect(yahooChartUrl('GC=F')).toBe(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?interval=1d&range=1mo&events=div%7Csplit',
    )
    expect(yahooChartUrl('^GSPC')).toBe(
      'https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=1d&range=1mo&events=div%7Csplit',
    )
    expect(yahooChartUrl('a/b?c=1#d')).toBe(
      'https://query1.finance.yahoo.com/v8/finance/chart/a%2Fb%3Fc%3D1%23d?interval=1d&range=1mo&events=div%7Csplit',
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

describe('parseYahooChart splits', () => {
  const chart = (events: unknown) => ({
    chart: {
      result: [
        {
          meta: { regularMarketPrice: 120, currency: 'USD', regularMarketTime: 1_781_000_000 },
          ...(events === undefined ? {} : { events }),
        },
      ],
      error: null,
    },
  })

  it('carries the splits the chart reports, as shares after per share before', () => {
    const result = parseYahooChart(
      'NVDA',
      chart({
        splits: {
          '1780000000': { date: 1_780_000_000, numerator: 10, denominator: 1, splitRatio: '10:1' },
          '1779000000': { date: 1_779_000_000, numerator: 1, denominator: 4, splitRatio: '1:4' },
        },
      }),
      new Date(),
    )

    expect(result.ok && result.quote.splits).toEqual([
      { at: new Date(1_779_000_000_000).toISOString(), ratio: 0.25 },
      { at: new Date(1_780_000_000_000).toISOString(), ratio: 10 },
    ])
  })

  it('leaves splits out where the chart has none or only nonsense', () => {
    for (const events of [
      undefined,
      { splits: {} },
      { splits: { x: { date: 1, numerator: 0, denominator: 1 } } },
      { splits: { x: { date: 1, numerator: 2, denominator: 2 } } },
      { splits: { x: { date: 0, numerator: 2, denominator: 1 } } },
      { splits: { x: { date: 1e20, numerator: 2, denominator: 1 } } },
    ]) {
      const result = parseYahooChart('AAPL', chart(events), new Date())
      expect(result.ok && 'splits' in result.quote).toBe(false)
    }
  })
})

describe('parseYahooChart guards', () => {
  const NOW = new Date('2026-08-01T12:00:00.000Z')

  it('rejects non-positive regularMarketPrice as no-price', () => {
    for (const price of [0, -12.5]) {
      const result = parseYahooChart(
        'AAPL',
        { chart: { result: [{ meta: { currency: 'USD', regularMarketPrice: price } }] } },
        NOW,
      )
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.failure.kind).toBe('no-price')
      }
    }
  })

  it('falls back to now instead of throwing RangeError on out-of-range regularMarketTime', () => {
    for (const time of [0, -100, 1e20]) {
      const result = parseYahooChart(
        'AAPL',
        {
          chart: {
            result: [
              { meta: { currency: 'USD', regularMarketPrice: 100, regularMarketTime: time } },
            ],
          },
        },
        NOW,
      )
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.quote.at).toBe(NOW.toISOString())
      }
    }
  })

  it('rejects mismatched meta.symbol to prevent wrong-instrument substitution', () => {
    const mismatch = parseYahooChart(
      'AAPL',
      {
        chart: {
          result: [{ meta: { symbol: 'WRONG', currency: 'USD', regularMarketPrice: 100 } }],
        },
      },
      NOW,
    )
    expect(mismatch.ok).toBe(false)
    if (!mismatch.ok) {
      expect(mismatch.failure.kind).toBe('no-price')
    }

    const matched = parseYahooChart(
      ' aapl ',
      {
        chart: {
          result: [{ meta: { symbol: 'AAPL', currency: 'USD', regularMarketPrice: 100 } }],
        },
      },
      NOW,
    )
    expect(matched.ok).toBe(true)
    if (matched.ok) {
      expect(matched.quote.symbol).toBe('aapl')
    }
  })
})

describe('parseYahooChart dividends', () => {
  const dividendIn = (dividends: unknown, meta: Record<string, unknown> = {}) => {
    const result = parseYahooChart(
      'KO',
      {
        chart: {
          result: [
            {
              meta: {
                regularMarketPrice: 70,
                currency: 'USD',
                regularMarketTime: 1_781_000_000,
                ...meta,
              },
              events: { dividends },
            },
          ],
          error: null,
        },
      },
      new Date('2026-06-02T00:00:00Z'),
    )
    return result.ok ? result.quote.dividend : result
  }
  const seconds = (at: string): number => Date.parse(at) / 1000

  it('carries the latest one, by the day of the exchange', () => {
    expect(
      dividendIn({
        '2': { date: seconds('2026-06-01T13:30:00Z'), amount: 0.51 },
        '1': { date: seconds('2026-05-28T13:30:00Z'), amount: 0.5 },
      }),
    ).toEqual({ day: '2026-06-01', amount: 0.51 })
    expect(
      dividendIn(
        { '1': { date: seconds('2026-05-31T23:00:00Z'), amount: 0.5 } },
        { gmtoffset: 36_000, currency: 'AUD' },
      ),
    ).toEqual({ day: '2026-06-01', amount: 0.5 })
  })

  it('gives no amount where its unit is in doubt', () => {
    const date = seconds('2026-06-01T13:30:00Z')
    const day = '2026-06-01'
    expect(dividendIn({ '1': { date, amount: 4 } }, { currency: 'GBp' })).toEqual({
      day,
      amount: null,
    })
    expect(dividendIn({ '1': { date, amount: 50 } })).toEqual({ day, amount: null })
    expect(dividendIn({ '1': { date, amount: 1, currency: 'EUR' } })).toEqual({ day, amount: null })
  })

  it('leaves out nonsense', () => {
    for (const dividends of [
      undefined,
      {},
      { '1': { date: 1 } },
      { '1': { date: 0, amount: 1 } },
    ]) {
      expect(dividendIn(dividends)).toBeUndefined()
    }
  })
})
