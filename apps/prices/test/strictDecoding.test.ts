import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readMarket } from '../src/cmsQuery'
import { toFxRate, toHolding, toPrice } from '../src/cmsTypes'
import worker from '../src/index'
import { storePrices } from '../src/stages'
import { createFakeBucket } from './fakes/bindings'
import { fakeCms } from './fakes/cms'
import { quoted } from './fixtures/stage'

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

  it('preserves a valid splitAt timestamp and omits null or invalid splitAt', () => {
    const splitAt = '2026-08-01T13:30:00.000Z'

    expect(toPrice({ ...VALID_PRICE, splitAt })).toEqual({ ...VALID_PRICE, splitAt })
    expect(toPrice({ ...VALID_PRICE, splitAt: null })).toEqual(VALID_PRICE)
    expect(toPrice({ ...VALID_PRICE, splitAt: 'not-a-date' })).toEqual(VALID_PRICE)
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

describe('toHolding symbol normalisation', () => {
  it('trims whitespace on legacy holding symbols and turns blank into null', () => {
    expect(toHolding({ id: 1, symbol: '  AAPL  ' })?.symbol).toBe('AAPL')
    expect(toHolding({ id: 2, symbol: '   ' })?.symbol).toBeNull()
    expect(toHolding({ id: 3, symbol: null })?.symbol).toBeNull()
  })
})

describe('readMarket single-symbol quarantine', () => {
  it('quarantines malformed price rows while keeping healthy symbols intact', async () => {
    const request = () =>
      Promise.resolve({
        prices: [VALID_PRICE, { ...VALID_PRICE, id: 2, symbol: 'MSFT', price: 0 }],
        fxRates: [VALID_FX],
      })

    const market = await readMarket(request, ['AAPL', 'MSFT'])

    expect([...market.prices.keys()]).toEqual(['AAPL'])
    expect([...market.malformedSymbols]).toEqual(['MSFT'])
    expect(market.malformedFxCount).toBe(0)
    expect(market.fxRates).toHaveLength(1)
  })

  it('counts malformed fx-rate rows without dropping valid rates or aborting the fleet', async () => {
    const request = () =>
      Promise.resolve({
        prices: [VALID_PRICE],
        fxRates: [VALID_FX, { ...VALID_FX, id: 9, quote: 'INVALID' }],
      })

    const market = await readMarket(request, ['AAPL'])

    expect([...market.prices.keys()]).toEqual(['AAPL'])
    expect([...market.malformedSymbols]).toEqual([])
    expect(market.malformedFxCount).toBe(1)
    expect(market.fxRates).toHaveLength(1)
  })

  it('skips writing or confirming quarantined symbols in storePrices while healthy symbols write cleanly', async () => {
    const cms = fakeCms()
    const result = await storePrices(
      cms.client,
      [
        quoted('AAPL', 215, '2026-08-01T01:00:00.000Z'),
        quoted('MSFT', 420, '2026-08-01T01:00:00.000Z'),
      ],
      new Map([['AAPL', VALID_PRICE as never]]),
      new Date('2026-08-01T01:00:00.000Z'),
      new Set(['AAPL', 'MSFT']),
      new Map(),
      [],
      new Set(['MSFT']),
    )

    expect(cms.prices.map((row) => row.symbol)).toEqual(['AAPL'])
    expect(cms.confirmed).toEqual([])
    expect(result.written).toBe(1)
    expect(result.rejected).toBe(1)
    expect([...result.fresh.keys()]).toEqual(['AAPL'])
    expect(result.errors).toEqual([expect.stringContaining('MSFT')])
    expect(result.logs).toContainEqual(
      expect.objectContaining({
        symbol: 'MSFT',
        ok: false,
        message: expect.stringContaining('quarantined —'),
      }),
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
          const bulkIds = url.searchParams.get('where[id][in]')

          if (init.method === 'PATCH' && bulkIds !== null) {
            const docs = bulkIds
              .split(',')
              .filter((raw) => raw !== '')
              .map((raw) => ({ id: Number(raw), ...body }))

            return Promise.resolve(Response.json({ docs, errors: [] }))
          }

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

  it('quarantines a single malformed stored row, reports HTTP 207, and still refreshes healthy holdings', async () => {
    const writtenPrices: Record<string, unknown>[] = []
    const tradeUnix = Math.floor(Date.parse('2026-08-01T00:30:00.000Z') / 1000)

    vi.stubGlobal('fetch', (input: unknown) => {
      const url = String(input)

      if (url.startsWith('https://query1.finance.yahoo.com/v8/finance/chart/AAPL')) {
        return Promise.resolve(
          Response.json({
            chart: {
              result: [
                {
                  meta: {
                    currency: 'USD',
                    symbol: 'AAPL',
                    regularMarketTime: tradeUnix,
                    regularMarketPrice: 215,
                  },
                },
              ],
              error: null,
            },
          }),
        )
      }

      if (url.startsWith('https://query1.finance.yahoo.com/v8/finance/chart/MSFT')) {
        return Promise.resolve(
          Response.json({
            chart: {
              result: [
                {
                  meta: {
                    currency: 'USD',
                    symbol: 'MSFT',
                    regularMarketTime: tradeUnix,
                    regularMarketPrice: 420,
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

    const cms: Pick<Fetcher, 'fetch'> = {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === 'string' ? input : input.toString())

        if (init?.method === 'POST' || init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>

          if (url.pathname === '/api/prices') {
            writtenPrices.push(body)
          }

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
                {
                  id: 2,
                  owner: 1,
                  kind: 'stock',
                  valuation: 'price-feed',
                  symbol: 'MSFT',
                  quantity: 5,
                  closedAt: null,
                },
              ],
            }),
          )
        }

        if (url.pathname === MARKET_LATEST_PATH) {
          return Promise.resolve(
            Response.json({
              prices: [VALID_PRICE, { ...VALID_PRICE, id: 2, symbol: 'MSFT', price: 0 }],
              fxRates: [],
            }),
          )
        }

        return Promise.resolve(Response.json({ docs: [] }))
      },
    }

    const env = {
      CMS: cms as Fetcher,
      OPS: createFakeBucket().bucket,
      AGENT_API_KEY: 'agent-key',
      REFRESH_TOKEN: TOKEN,
    } as unknown as Env

    const response = await worker.fetch(postRefresh(), env, ctx())
    const summary = (await response.json()) as {
      quotesResolved: number
      quotesRejected: number
      pricesWritten: number
      errors: readonly string[]
    }

    expect(response.status).toBe(207)
    expect(summary.quotesResolved).toBe(1)
    expect(summary.quotesRejected).toBe(1)
    expect(summary.pricesWritten).toBe(1)
    expect(writtenPrices.map((row) => row['symbol'])).toEqual(['AAPL'])
    expect(summary.errors.some((entry) => entry.includes('MSFT'))).toBe(true)
  })
})
