import { describe, expect, it } from 'vitest'
import {
  MARKET_LATEST_PATH,
  MARKET_SYMBOLS_MAX_QUERY_BYTES,
  parseMarket,
  readLatestMarket,
} from '../src/market'

const symbols = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, index) => `S${String(index).padStart(4, '0')}`)

describe('readLatestMarket', () => {
  it('asks for the rates on the first batch only', async () => {
    const asked: string[] = []

    await readLatestMarket((path) => {
      asked.push(path)
      return Promise.resolve({ prices: [], fxRates: [] })
    }, symbols(501))

    expect(
      asked.map((path) => new URL(path, 'https://cms.invalid').searchParams.get('fx')),
    ).toEqual([null, '0'])
  })

  it('asks for no rates when the caller wants prices only', async () => {
    const asked: string[] = []

    await readLatestMarket(
      (path) => {
        asked.push(path)
        return Promise.resolve({})
      },
      ['AAPL'],
      { rates: false },
    )

    expect(asked).toEqual([`${MARKET_LATEST_PATH}?symbols=AAPL&fx=0`])
  })

  it('fails the whole read when one batch fails, so no caller mistakes it for nothing stored', async () => {
    let calls = 0
    const read = (): Promise<unknown> => {
      calls += 1
      return calls === 2
        ? Promise.reject(new Error('the CMS answered 503'))
        : Promise.resolve({ prices: [], fxRates: [] })
    }

    await expect(readLatestMarket(read, symbols(501))).rejects.toThrow('the CMS answered 503')
  })

  it('batches by encoded symbols query length even when count is below 500', async () => {
    const longSymbols = Array.from(
      { length: 250 },
      (_, index) => `LONG=SYM^${String(index).padStart(14, '0')}`,
    )
    const asked: string[] = []

    await readLatestMarket((path) => {
      asked.push(path)
      return Promise.resolve({ prices: [], fxRates: [] })
    }, longSymbols)

    expect(asked.length).toBeGreaterThan(1)
    for (const path of asked) {
      const encodedValue = path.split('symbols=')[1]?.split('&')[0] ?? ''
      expect(encodedValue.length).toBeLessThanOrEqual(MARKET_SYMBOLS_MAX_QUERY_BYTES)
    }
    expect(
      asked.map((path) => new URL(path, 'https://cms.invalid').searchParams.get('fx')),
    ).toEqual([null, ...new Array(asked.length - 1).fill('0')])
  })

  it('preserves empty-symbols behavior to still fetch FX rates', async () => {
    const asked: string[] = []

    const result = await readLatestMarket((path) => {
      asked.push(path)
      return Promise.resolve({
        prices: [],
        fxRates: [{ base: 'EUR', quote: 'USD', rate: 1.1 }],
      })
    }, [])

    expect(asked).toEqual([`${MARKET_LATEST_PATH}?symbols=`])
    expect(result.fxRates).toHaveLength(1)
  })
})

describe('parseMarket', () => {
  it('keeps the well-formed rows and the split a price carries', () => {
    const market = parseMarket({
      prices: [
        {
          symbol: 'AAPL',
          price: 200,
          currency: 'USD',
          source: 'yahoo',
          fetchedAt: '2026-12-01T00:00:00.000Z',
          checkedAt: '2026-12-01T01:00:00.000Z',
          splitAt: '2026-11-30T00:00:00.000Z',
          splitRatio: 4,
          dividendDay: '2026-11-20T00:00:00.000Z',
          dividendAmount: 0.26,
        },
        { symbol: 'BAD', price: 'x', currency: 'USD' },
      ],
      fxRates: [
        {
          base: 'EUR',
          quote: 'USD',
          rate: 1.1,
          fetchedAt: '2026-12-01T00:00:00.000Z',
          checkedAt: '2026-12-01T00:00:00.000Z',
        },
        { base: 'EUR', quote: 'XXX', rate: 1 },
      ],
    })

    expect([...market.prices.keys()]).toEqual(['AAPL'])
    expect(market.fxRates).toHaveLength(1)
    expect(market.splits.get('AAPL')).toEqual({ at: '2026-11-30T00:00:00.000Z', ratio: 4 })
    expect(market.dividends.get('AAPL')).toEqual({
      day: '2026-11-20',
      amount: 0.26,
      currency: 'USD',
    })
  })

  it('rejects non-positive and non-finite prices and fx rates', () => {
    const validTimestamps = {
      fetchedAt: '2026-12-01T00:00:00.000Z',
      checkedAt: '2026-12-01T01:00:00.000Z',
    }
    const market = parseMarket({
      prices: [
        { symbol: 'ZERO', price: 0, currency: 'USD', ...validTimestamps },
        { symbol: 'NEG', price: -12.5, currency: 'USD', ...validTimestamps },
        { symbol: 'NAN', price: Number.NaN, currency: 'USD', ...validTimestamps },
        { symbol: 'INF', price: Number.POSITIVE_INFINITY, currency: 'USD', ...validTimestamps },
        { symbol: 'GOOD', price: 42.5, currency: 'USD', ...validTimestamps },
      ],
      fxRates: [
        { base: 'EUR', quote: 'USD', rate: 0, ...validTimestamps },
        { base: 'EUR', quote: 'GBP', rate: -0.85, ...validTimestamps },
        { base: 'EUR', quote: 'RON', rate: Number.NaN, ...validTimestamps },
        { base: 'EUR', quote: 'CHF', rate: Number.POSITIVE_INFINITY, ...validTimestamps },
        { base: 'EUR', quote: 'JPY', rate: 162.4, ...validTimestamps },
      ],
    })

    expect([...market.prices.keys()]).toEqual(['GOOD'])
    expect(market.fxRates.map((rate) => `${rate.base}/${rate.quote}`)).toEqual(['EUR/JPY'])
  })
})
