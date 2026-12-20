import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readMarket } from '../src/cmsQuery'
import { toFxRate, toPrice } from '../src/cmsTypes'
import worker from '../src/index'
import { createFakeBucket } from './fakes/bindings'

const TOKEN = 'test-refresh-token-not-a-real-secret'

const ORIGIN = 'https://portfolio-prices.example.workers.dev'

const VALID_TIME = '2026-08-01T00:00:00.000Z'

const VALID_PRICE = {
  id: 1,
  symbol: 'AAPL',
  price: 210.5,
  currency: 'USD',
  source: 'yahoo',
  fetchedAt: VALID_TIME,
  checkedAt: VALID_TIME,
}

const VALID_FX = {
  id: 2,
  base: 'EUR',
  quote: 'USD',
  rate: 1.15,
  source: 'frankfurter',
  fetchedAt: VALID_TIME,
  checkedAt: VALID_TIME,
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('strict toPrice decoding', () => {
  it('accepts a well-formed price row', () => {
    expect(toPrice(VALID_PRICE)).toEqual(VALID_PRICE)
  })

  it.each([
    ['empty symbol', { ...VALID_PRICE, symbol: '   ' }],
    ['missing symbol', { ...VALID_PRICE, symbol: undefined }],
    ['zero price', { ...VALID_PRICE, price: 0 }],
    ['negative price', { ...VALID_PRICE, price: -5 }],
    ['non-finite price', { ...VALID_PRICE, price: Number.NaN }],
    ['missing price', { ...VALID_PRICE, price: undefined }],
    ['missing currency', { ...VALID_PRICE, currency: undefined }],
    ['invalid currency', { ...VALID_PRICE, currency: 'ZZZ' }],
    ['invalid fetchedAt', { ...VALID_PRICE, fetchedAt: 'not-a-date' }],
    ['missing checkedAt', { ...VALID_PRICE, checkedAt: undefined }],
  ])('rejects malformed price row (%s)', (_label, row) => {
    expect(toPrice(row)).toBeNull()
  })
})

describe('strict toFxRate decoding', () => {
  it('accepts a well-formed fx-rate row', () => {
    expect(toFxRate(VALID_FX)).toEqual(VALID_FX)
  })

  it.each([
    ['missing base', { ...VALID_FX, base: undefined }],
    ['invalid base', { ...VALID_FX, base: 'XXX' }],
    ['missing quote', { ...VALID_FX, quote: undefined }],
    ['invalid quote', { ...VALID_FX, quote: 'BTC' }],
    ['zero rate', { ...VALID_FX, rate: 0 }],
    ['negative rate', { ...VALID_FX, rate: -1.1 }],
    ['missing rate', { ...VALID_FX, rate: undefined }],
    ['invalid fetchedAt', { ...VALID_FX, fetchedAt: '' }],
    ['missing checkedAt', { ...VALID_FX, checkedAt: undefined }],
  ])('rejects malformed fx-rate row (%s)', (_label, row) => {
    expect(toFxRate(row)).toBeNull()
  })
})

describe('readMarket strict failure', () => {
  it('throws loudly when CMS returns malformed price rows instead of dropping incumbents', async () => {
    const request = () =>
      Promise.resolve({
        prices: [VALID_PRICE, { ...VALID_PRICE, id: 2, symbol: 'MSFT', price: 0 }],
        fxRates: [VALID_FX],
      })

    await expect(readMarket(request, ['AAPL', 'MSFT'])).rejects.toThrow(
      /malformed rows \(1 prices, 0 fx-rates failed decoding\)/,
    )
  })

  it('throws loudly when CMS returns malformed fx-rate rows', async () => {
    const request = () =>
      Promise.resolve({
        prices: [VALID_PRICE],
        fxRates: [VALID_FX, { ...VALID_FX, id: 9, quote: 'INVALID' }],
      })

    await expect(readMarket(request, ['AAPL'])).rejects.toThrow(
      /malformed rows \(0 prices, 1 fx-rates failed decoding\)/,
    )
  })
})

describe('/refresh HTTP status on degraded observations', () => {
  const ctx = (): ExecutionContext =>
    ({
      waitUntil: () => undefined,
      passThroughOnException: () => undefined,
    }) as unknown as ExecutionContext

  const makeEnv = (storedPrice: Record<string, unknown>): Env => {
    const cms: Pick<Fetcher, 'fetch'> = {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === 'string' ? input : input.toString())

        if (init?.method === 'POST' || init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>

          return Promise.resolve(Response.json({ doc: { id: 1, ...body } }))
        }

        if (url.pathname === '/api/user-settings') {
          return Promise.resolve(
            Response.json({
              docs: [
                {
                  id: 1,
                  owner: { id: 1, email: 'a@example.invalid', status: 'active' },
                  baseCurrency: 'USD',
                  priceStaleAfterMinutes: 120,
                  fxStaleAfterHours: 36,
                  manualValueStaleAfterDays: 180,
                },
              ],
            }),
          )
        }

        if (url.pathname === '/api/holdings') {
          return Promise.resolve(
            Response.json({
              docs: [
                {
                  id: 1,
                  owner: 1,
                  kind: 'stock',
                  valuation: 'price-feed',
                  symbol: 'AAPL',
                  quantity: 10,
                  closedAt: null,
                },
              ],
            }),
          )
        }

        if (url.pathname === MARKET_LATEST_PATH) {
          return Promise.resolve(Response.json({ prices: [storedPrice], fxRates: [] }))
        }

        return Promise.resolve(Response.json({ docs: [] }))
      },
    }

    return {
      CMS: cms as Fetcher,
      OPS: createFakeBucket().bucket,
      AGENT_API_KEY: 'agent-key',
      REFRESH_TOKEN: TOKEN,
    } as unknown as Env
  }

  const postRefresh = () =>
    new Request(`${ORIGIN}/refresh`, {
      method: 'POST',
      headers: { 'x-refresh-token': TOKEN },
    }) as Parameters<typeof worker.fetch>[0]

  it('returns HTTP 207 when a held symbol fails upstream even if summary.errors is empty', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('upstream down', { status: 503 })))

    const response = await worker.fetch(postRefresh(), makeEnv(VALID_PRICE), ctx())
    const summary = (await response.json()) as {
      quotesFailed: number
      errors: readonly string[]
    }

    expect(summary.quotesFailed).toBe(1)
    expect(summary.errors).toEqual([])
    expect(response.status).toBe(207)
  })

  it('returns HTTP 207 when a quote is rejected as not-confirmed even if summary.errors is empty', async () => {
    const tradeUnix = Math.floor(Date.parse(VALID_TIME) / 1000)

    vi.stubGlobal('fetch', (input: unknown) => {
      if (String(input).startsWith('https://query1.finance.yahoo.com/')) {
        return Promise.resolve(
          Response.json({
            chart: {
              result: [
                {
                  meta: {
                    currency: 'USD',
                    symbol: 'AAPL',
                    regularMarketTime: tradeUnix,
                    regularMarketPrice: 510,
                  },
                },
              ],
              error: null,
            },
          }),
        )
      }

      return Promise.resolve(new Response('not found', { status: 404 }))
    })

    const response = await worker.fetch(postRefresh(), makeEnv(VALID_PRICE), ctx())
    const summary = (await response.json()) as {
      quotesRejected: number
      errors: readonly string[]
    }

    expect(summary.quotesRejected).toBe(1)
    expect(summary.errors).toEqual([])
    expect(response.status).toBe(207)
  })

  it('returns HTTP 200 on a clean refresh with no failures, conflicts, or errors', async () => {
    const tradeUnix = Math.floor(Date.parse(VALID_TIME) / 1000)

    vi.stubGlobal('fetch', (input: unknown) => {
      if (String(input).startsWith('https://query1.finance.yahoo.com/')) {
        return Promise.resolve(
          Response.json({
            chart: {
              result: [
                {
                  meta: {
                    currency: 'USD',
                    symbol: 'AAPL',
                    regularMarketTime: tradeUnix,
                    regularMarketPrice: 210.5,
                  },
                },
              ],
              error: null,
            },
          }),
        )
      }

      return Promise.resolve(new Response('not found', { status: 404 }))
    })

    const response = await worker.fetch(postRefresh(), makeEnv(VALID_PRICE), ctx())
    const summary = (await response.json()) as {
      quotesResolved: number
      quotesFailed: number
      quotesRejected: number
      errors: readonly string[]
    }

    expect(summary).toMatchObject({
      quotesResolved: 1,
      quotesFailed: 0,
      quotesRejected: 0,
      errors: [],
    })
    expect(response.status).toBe(200)
  })
})
