import { describe, expect, it } from 'vitest'
import { MARKET_LATEST_PATH, parseMarket, readLatestMarket } from '../src/market'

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
  })
})
