import type { ChainOutcome } from '@portfolio/shared/quotes'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { planSymbols, settleQuotes } from '../src/lookup'
import { BACKOFF_KEY, BACKOFF_THRESHOLD } from '../src/quoteBackoff'
import { runRefresh } from '../src/run'
import { createFakeBucket, createFakeMailer } from './fakes/bindings'
import { YAHOO_CHART_FIXTURES } from './fixtures/yahoo'

const okOutcome = (symbol: string): ChainOutcome => ({
  symbol,
  quote: { symbol, price: 100, currency: 'USD', at: '2026-08-01T00:00:00.000Z' },
  source: 'yahoo',
  attempts: [{ source: 'yahoo', ok: true, message: '100 USD', kind: null, status: null }],
})

const settingsRow = (owner: number) => ({
  id: owner,
  owner: { id: owner, email: `tenant${owner}@example.invalid`, status: 'active' },
  baseCurrency: 'EUR',
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('planSymbols fairness and hygiene', () => {
  it('filters malformed symbols before scheduling and prioritizes held symbols over watched', () => {
    const plan = planSymbols(
      [
        {
          heldSymbols: ['../evil', 'A'.repeat(25), 'BAD SYMBOL', 'AAPL'],
          watchedSymbols: ['W1', 'W2', 'W3', 'BAD..SYM'],
        },
        {
          heldSymbols: ['TLV.RO'],
          watchedSymbols: ['W4'],
        },
      ],
      { maxHeldPerTenant: 10, maxWatchedPerTenant: 2, globalCap: 10 },
    )

    expect(plan.malformedCount).toBe(4)
    expect(plan.heldSymbols).toEqual(['AAPL', 'TLV.RO'])
    expect(plan.symbols).toEqual(['AAPL', 'TLV.RO', 'W1', 'W4', 'W2'])
  })

  it('enforces per-tenant fair share and global cap via round-robin so one tenant cannot starve another', () => {
    const noisyTenant = {
      heldSymbols: Array.from({ length: 150 }, (_, index) => `NOISY${index}`),
      watchedSymbols: Array.from({ length: 500 }, (_, index) => `NW${index}`),
    }
    const normalTenant = {
      heldSymbols: ['AAPL', 'ASML.AS', 'TLV.RO'],
      watchedSymbols: ['VOD.L'],
    }

    const plan = planSymbols([noisyTenant, normalTenant], {
      maxHeldPerTenant: 100,
      maxWatchedPerTenant: 50,
      globalCap: 120,
    })

    // Normal tenant's 3 held symbols are guaranteed to be in the very first rounds.
    expect(plan.heldSymbols.slice(0, 6)).toEqual([
      'NOISY0',
      'AAPL',
      'NOISY1',
      'ASML.AS',
      'NOISY2',
      'TLV.RO',
    ])
    expect(plan.symbols.length).toBeLessThanOrEqual(120)
    // Noisy tenant is capped at 100 held + at most remaining global cap for watched.
    expect(plan.heldSymbols.filter((symbol) => symbol.startsWith('NOISY'))).toHaveLength(100)
  })

  it('skips backed-off watched symbols while never backing off held symbols', () => {
    const backedOff = new Set(['DEAD1', 'AAPL'])
    const plan = planSymbols(
      [
        {
          heldSymbols: ['AAPL'],
          watchedSymbols: ['DEAD1', 'LIVE1'],
        },
      ],
      { backedOff },
    )

    expect(plan.heldSymbols).toEqual(['AAPL'])
    expect(plan.symbols).toEqual(['AAPL', 'LIVE1'])
    expect(plan.skippedBackoffCount).toBe(1)
  })
})

describe('settleQuotes bounded concurrency and incremental batches', () => {
  it('runs with bounded concurrency, flushes each batch incrementally, and stops on deadline', async () => {
    const controller = new AbortController()
    let inFlight = 0
    let peakInFlight = 0
    const flushedBatches: number[] = []

    const symbols = Array.from({ length: 50 }, (_, index) => `SYM${index}`)

    await settleQuotes(
      symbols,
      (batch) => {
        flushedBatches.push(batch.length)
        if (flushedBatches.length === 2) {
          controller.abort()
        }
      },
      {
        concurrency: 8,
        batchSize: 15,
        deadline: controller.signal,
        resolve: async (symbol) => {
          inFlight += 1
          peakInFlight = Math.max(peakInFlight, inFlight)
          await Promise.resolve()
          inFlight -= 1

          return okOutcome(symbol)
        },
      },
    )

    expect(peakInFlight).toBeLessThanOrEqual(8)
    expect(flushedBatches).toEqual([15, 15])
  })
})

describe('multi-tenant starvation regression (650+ symbols)', () => {
  it('resolves and writes valid tenant holdings well within budget even with 650+ bogus watched symbols', async () => {
    const writtenPrices: string[] = []
    const fetchedUrls: string[] = []

    vi.stubGlobal('fetch', (input: unknown) => {
      const url = String(input)
      fetchedUrls.push(url)

      if (url.startsWith('https://api.frankfurter.dev/')) {
        return Promise.resolve(
          Response.json({ amount: 1, base: 'EUR', date: '2026-07-31', rates: { USD: 1.25 } }),
        )
      }

      if (url.includes('/v8/finance/chart/AAPL')) {
        return Promise.resolve(Response.json(YAHOO_CHART_FIXTURES.aapl))
      }

      if (url.includes('/v8/finance/chart/ASML.AS')) {
        return Promise.resolve(Response.json(YAHOO_CHART_FIXTURES.asmlAs))
      }

      if (url.includes('/v8/finance/chart/TLV.RO')) {
        return Promise.resolve(Response.json(YAHOO_CHART_FIXTURES.tlvRo))
      }

      return Promise.resolve(
        Response.json({
          chart: { result: null, error: { code: 'Not Found', description: 'No data found' } },
        }),
      )
    })

    const bogusWatched = Array.from({ length: 650 }, (_, index) => ({
      id: 1000 + index,
      owner: 1,
      quoteSymbol: index < 10 ? `../BAD_${index}` : `BOGUS${index}`,
    }))

    const bucket = createFakeBucket()
    let priceReads = 0
    const cms: Pick<Fetcher, 'fetch'> = {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === 'string' ? input : input.toString())

        if ((init?.method ?? 'GET') === 'GET' && url.pathname === '/api/prices') {
          priceReads += 1
        }

        if (init?.method === 'POST' && url.pathname === '/api/prices') {
          const body = JSON.parse(String(init.body)) as { symbol: string }
          writtenPrices.push(body.symbol)

          return Promise.resolve(Response.json({ doc: { id: writtenPrices.length, ...body } }))
        }

        if (init?.method === 'POST' || init?.method === 'PATCH') {
          return Promise.resolve(
            Response.json({ doc: { id: 1, ...JSON.parse(String(init.body)) } }),
          )
        }

        if (url.pathname === '/api/user-settings') {
          return Promise.resolve(
            Response.json({ docs: [settingsRow(1), settingsRow(2), settingsRow(3)] }),
          )
        }

        if (url.pathname === '/api/holdings') {
          return Promise.resolve(
            Response.json({
              docs: [
                {
                  id: 1,
                  owner: 2,
                  kind: 'stock',
                  valuation: 'price-feed',
                  symbol: 'AAPL',
                  quantity: 10,
                  closedAt: null,
                },
                {
                  id: 2,
                  owner: 2,
                  kind: 'stock',
                  valuation: 'price-feed',
                  symbol: 'ASML.AS',
                  quantity: 5,
                  closedAt: null,
                },
                {
                  id: 3,
                  owner: 3,
                  kind: 'stock',
                  valuation: 'price-feed',
                  symbol: 'TLV.RO',
                  quantity: 100,
                  closedAt: null,
                },
              ],
            }),
          )
        }

        if (url.pathname === '/api/research') {
          return Promise.resolve(Response.json({ docs: bogusWatched }))
        }

        return Promise.resolve(Response.json({ docs: [] }))
      },
    }

    const env = {
      CMS: cms as Fetcher,
      BACKUPS: bucket.bucket,
      EMAIL: createFakeMailer().binding,
      MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
      AGENT_API_KEY: 'agent-key',
      REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
    } as unknown as Env

    const started = Date.now()
    const summary = await runRefresh(env, 'manual', 10_000)
    const elapsedMs = Date.now() - started

    // Valid tenant holdings were ALL resolved and written to CMS immediately.
    expect(writtenPrices).toEqual(expect.arrayContaining(['AAPL', 'ASML.AS', 'TLV.RO']))
    expect(summary.pricesWritten).toBe(3)
    expect(summary.partial).toBe(false)
    expect(summary.deferredHeldCount).toBe(0)
    // Unscheduled watched symbols never trigger stored-price CMS read amplification.
    expect(priceReads).toBeLessThanOrEqual(4)
    // Completed well within budget (not 65 seconds!).
    expect(elapsedMs).toBeLessThan(5000)
    // Malformed symbols were never sent over the network.
    expect(fetchedUrls.some((url) => url.includes('BAD_'))).toBe(false)
    // Tenant 1's 650 bogus watched symbols were capped at the per-tenant share (50).
    expect(summary.symbols.length).toBeLessThanOrEqual(53)
    // Failing watched symbols were recorded in backoff state.
    expect(bucket.objects.has(BACKOFF_KEY)).toBe(true)

    // After BACKOFF_THRESHOLD consecutive failures, bogus watched symbols are skipped automatically.
    const prior = JSON.parse(bucket.objects.get(BACKOFF_KEY)?.body ?? '{}') as Record<
      string,
      { consecutiveFailures: number; retryAfter: string }
    >
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    for (const key of Object.keys(prior)) {
      prior[key] = { consecutiveFailures: BACKOFF_THRESHOLD, retryAfter: future }
    }
    bucket.objects.set(BACKOFF_KEY, { body: JSON.stringify(prior), uploaded: new Date() })

    fetchedUrls.length = 0
    const secondRun = await runRefresh(env, 'manual', 10_000)
    expect(secondRun.heldSymbols).toEqual(['AAPL', 'TLV.RO', 'ASML.AS'])
    expect(fetchedUrls.some((url) => url.includes('BOGUS10'))).toBe(false)
  })

  it('values all 101+ held symbols from stored prices and rotates deferred live refreshes across runs', async () => {
    const symbols = Array.from({ length: 101 }, (_, i) => `SYM${String(i).padStart(3, '0')}`)
    const stored = new Map(
      symbols.map((symbol, index) => [
        symbol,
        {
          id: index + 1,
          symbol,
          price: 10,
          currency: 'USD',
          source: 'yahoo',
          fetchedAt: `2026-04-01T00:${String(Math.floor(index / 60)).padStart(2, '0')}:${String(index % 60).padStart(2, '0')}.000Z`,
          checkedAt: `2026-04-01T00:${String(Math.floor(index / 60)).padStart(2, '0')}:${String(index % 60).padStart(2, '0')}.000Z`,
        },
      ]),
    )
    const savedSnapshots: Array<{ totalValue: number; unvaluedCount: number }> = []
    let nextPriceId = 1000
    let writeClock = Date.parse('2026-04-10T00:00:00.000Z')

    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (new URL(url).hostname === 'query1.finance.yahoo.com') {
          return Promise.resolve(
            Response.json({
              chart: {
                result: [
                  {
                    meta: {
                      regularMarketPrice: 10,
                      currency: 'USD',
                      regularMarketTime: 1_775_800_000,
                    },
                  },
                ],
              },
            }),
          )
        }
        return Promise.resolve(new Response('not found', { status: 404 }))
      }),
    )

    const cms: Pick<Fetcher, 'fetch'> = {
      fetch(input, init) {
        const url = new URL(
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
        )
        const method = init?.method ?? 'GET'

        if (method === 'POST' && url.pathname === '/api/prices') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            symbol: string
            price: number
            currency: string
            source: string
            fetchedAt: string
            checkedAt?: string
          }
          writeClock += 1000
          const nowIso = new Date(writeClock).toISOString()
          const doc = {
            id: nextPriceId++,
            symbol: body.symbol,
            price: body.price,
            currency: body.currency,
            source: body.source,
            fetchedAt: nowIso,
            checkedAt: nowIso,
          }
          stored.set(body.symbol, doc)
          return Promise.resolve(Response.json({ doc }, { status: 201 }))
        }

        if (method === 'PATCH' && url.pathname.startsWith('/api/prices/')) {
          const id = Number(url.pathname.split('/').pop())
          writeClock += 1000
          const nowIso = new Date(writeClock).toISOString()
          for (const [symbol, doc] of stored) {
            if (doc.id === id) {
              const updated = { ...doc, checkedAt: nowIso }
              stored.set(symbol, updated)
              return Promise.resolve(Response.json({ doc: updated }))
            }
          }
          return Promise.resolve(Response.json({ doc: { id } }))
        }

        if (method === 'POST' && url.pathname === '/api/snapshots') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            totalValue: number
            unvaluedCount: number
          }
          savedSnapshots.push(body)
          return Promise.resolve(
            Response.json({ doc: { id: savedSnapshots.length, ...body } }, { status: 201 }),
          )
        }

        if (url.pathname === '/api/prices') {
          const inParam = url.searchParams.get('where[symbol][in]')
          const eqParam = url.searchParams.get('where[symbol][equals]')
          const wanted = inParam ? inParam.split(',') : eqParam ? [eqParam] : [...stored.keys()]
          const docs = wanted.flatMap((symbol) => {
            const doc = stored.get(symbol)
            return doc ? [doc] : []
          })
          return Promise.resolve(Response.json({ docs }))
        }

        if (url.pathname === '/api/user-settings') {
          return Promise.resolve(
            Response.json({
              docs: [{ ...settingsRow(7), baseCurrency: 'USD', priceConfirmMinutes: 0 }],
            }),
          )
        }

        if (url.pathname === '/api/holdings') {
          return Promise.resolve(
            Response.json({
              docs: symbols.map((symbol, index) => ({
                id: index + 1,
                owner: 7,
                kind: 'stock',
                valuation: 'price-feed',
                symbol,
                quantity: 1,
                closedAt: null,
              })),
            }),
          )
        }

        return Promise.resolve(Response.json({ docs: [] }))
      },
    }

    const env = {
      CMS: cms as Fetcher,
      BACKUPS: createFakeBucket().bucket,
      EMAIL: createFakeMailer().binding,
      MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
      AGENT_API_KEY: 'agent-key',
      REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
    } as unknown as Env

    const run1 = await runRefresh(env, 'manual', 10_000)
    expect(run1.heldSymbols).toHaveLength(100)
    expect(run1.heldSymbols).not.toContain('SYM100')
    expect(run1.deferredHeldCount).toBe(1)
    expect(run1.partial).toBe(false)
    expect(run1.unvaluedCount).toBe(0)
    expect(savedSnapshots[0]).toMatchObject({ totalValue: 1010, unvaluedCount: 0 })

    // Run 2 picks the stalest symbol (SYM100) FIRST instead of dropping it again.
    const run2 = await runRefresh(env, 'manual', 10_000)
    expect(run2.heldSymbols[0]).toBe('SYM100')
    expect(run2.deferredHeldCount).toBe(1)
    expect(run2.partial).toBe(false)
    expect(run2.unvaluedCount).toBe(0)
    expect(savedSnapshots[1]).toMatchObject({ totalValue: 1010, unvaluedCount: 0 })
  })

  it('resolves and persists all held symbols before partially populated watchlist lookups run', async () => {
    const written: string[] = []
    const watched = Array.from({ length: 640 }, (_, index) => ({
      id: 1000 + index,
      owner: 1,
      quoteSymbol: `WATCH${index}`,
    }))

    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (new URL(url).hostname === 'query1.finance.yahoo.com') {
          return Promise.resolve(
            Response.json({
              chart: {
                result: [
                  {
                    meta: {
                      regularMarketPrice: 50,
                      currency: 'USD',
                      regularMarketTime: 1_775_800_000,
                    },
                  },
                ],
              },
            }),
          )
        }
        return Promise.resolve(new Response('not found', { status: 404 }))
      }),
    )

    const cms: Pick<Fetcher, 'fetch'> = {
      fetch: async (input, init) => {
        const url = new URL(
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
        )
        const method = init?.method ?? 'GET'

        if (method === 'GET' && url.pathname === '/api/prices') {
          const inParam = url.searchParams.get('where[symbol][in]') ?? ''
          const eqParam = url.searchParams.get('where[symbol][equals]') ?? ''
          if (inParam.includes('WATCH') || eqParam.startsWith('WATCH')) {
            await new Promise((resolve) => setTimeout(resolve, 40))
          }
          // One stored watched symbol forces fallback reads for the remaining 49 watched symbols.
          if (inParam.includes('WATCH0')) {
            return Response.json({
              docs: [
                {
                  id: 9000,
                  symbol: 'WATCH0',
                  price: 12,
                  currency: 'USD',
                  source: 'yahoo',
                  fetchedAt: '2026-04-01T00:00:00.000Z',
                  checkedAt: '2026-04-01T00:00:00.000Z',
                },
              ],
            })
          }
          return Response.json({ docs: [] })
        }

        if (method === 'POST' && url.pathname === '/api/prices') {
          const body = JSON.parse(String(init?.body ?? '{}')) as { symbol: string }
          written.push(body.symbol)
          return Response.json({ doc: { id: written.length, ...body } }, { status: 201 })
        }

        if (method === 'POST' || method === 'PATCH') {
          return Response.json({ doc: { id: 1, ...JSON.parse(String(init?.body ?? '{}')) } })
        }

        if (url.pathname === '/api/user-settings') {
          return Response.json({
            docs: [settingsRow(1), { ...settingsRow(2), baseCurrency: 'USD' }],
          })
        }

        if (url.pathname === '/api/holdings') {
          return Response.json({
            docs: [
              {
                id: 1,
                owner: 2,
                kind: 'stock',
                valuation: 'price-feed',
                symbol: 'AAPL',
                quantity: 1,
                closedAt: null,
              },
              {
                id: 2,
                owner: 2,
                kind: 'stock',
                valuation: 'price-feed',
                symbol: 'MSFT',
                quantity: 1,
                closedAt: null,
              },
              {
                id: 3,
                owner: 2,
                kind: 'stock',
                valuation: 'price-feed',
                symbol: 'NVDA',
                quantity: 1,
                closedAt: null,
              },
            ],
          })
        }

        if (url.pathname === '/api/research') {
          return Response.json({ docs: watched })
        }

        return Response.json({ docs: [] })
      },
    }

    const env = {
      CMS: cms as Fetcher,
      BACKUPS: createFakeBucket().bucket,
      EMAIL: createFakeMailer().binding,
      MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
      AGENT_API_KEY: 'agent-key',
      REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
    } as unknown as Env

    const summary = await runRefresh(env, 'manual', 250)

    expect(written).toEqual(expect.arrayContaining(['AAPL', 'MSFT', 'NVDA']))
    expect(summary.unvaluedCount).toBe(0)
  })
})
