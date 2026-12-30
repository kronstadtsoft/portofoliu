import { RouterContextProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { listHoldingVersions, wasSymbolUnverified } from '../app/lib/cms-docs.server'
import type { CmsReader } from '../app/lib/cms-read.server'
import { cloudflareContext } from '../app/lib/context'
import { action as holdingsAction, loader as holdingsLoader } from '../app/routes/holdings'

function makeContext(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const cmsFetch = vi.fn(handler)
  const context = new RouterContextProvider()
  context.set(cloudflareContext, {
    env: { CMS: { fetch: cmsFetch } } as unknown as Env,
    ctx: { waitUntil: vi.fn() } as unknown as ExecutionContext,
  })
  return { context, cmsFetch }
}

function fakeReader(read: (path: string) => unknown): CmsReader {
  const run = (path: string) => Promise.resolve().then(() => read(path))
  return {
    read: run,
    readMaybe: run,
    fetch: () => Promise.resolve(new Response(null, { status: 200 })),
  }
}

describe('listHoldingVersions and wasSymbolUnverified', () => {
  it('requests limit=25 and fails closed (returns null) on malformed rows or read errors', async () => {
    const requested: string[] = []
    const valid = await listHoldingVersions(
      fakeReader((path) => {
        requested.push(path)
        return {
          docs: [
            {
              version: { quantity: 50, splitDecisions: { '2026-06-10T13:30:00.000Z': 'applied' } },
            },
            { version: { quantity: 5, splitDecisions: null } },
          ],
        }
      }),
      7,
    )
    expect(requested[0]).toContain('limit=25')
    expect(valid).toEqual([
      { quantity: 50, splitDecisions: { '2026-06-10T13:30:00.000Z': 'applied' } },
      { quantity: 5, splitDecisions: {} },
    ])

    // Malformed row (missing quantity) must fail closed rather than silently dropping the row.
    expect(
      await listHoldingVersions(
        fakeReader(() => ({
          docs: [
            { version: { quantity: 50, splitDecisions: {} } },
            { version: { quantity: 'bad' } },
          ],
        })),
        7,
      ),
    ).toBeNull()

    // Malformed splitDecisions must fail closed.
    expect(
      await listHoldingVersions(
        fakeReader(() => ({
          docs: [{ version: { quantity: 50, splitDecisions: { bad: 'bogus' } } }],
        })),
        7,
      ),
    ).toBeNull()

    // Non-array docs payload fails closed.
    expect(
      await listHoldingVersions(
        fakeReader(() => ({ docs: null })),
        7,
      ),
    ).toBeNull()

    // Read failure fails closed.
    expect(
      await listHoldingVersions(
        fakeReader(() => {
          throw new Error('cms down')
        }),
        7,
      ),
    ).toBeNull()
  })

  it('queries and enforces both [savedAt - 5s, savedAt + 60s] bounds in wasSymbolUnverified', async () => {
    const savedAt = '2026-08-04T12:00:00.000Z'
    const asked: URL[] = []
    const readerFor = (at: string | null) =>
      fakeReader((path) => {
        asked.push(new URL(`https://cms.test${path}`))
        return {
          docs: at === null ? [] : [{ id: 1, symbol: 'MYST.RO', source: 'cms', ok: false, at }],
        }
      })

    // Inside window (inclusive lower and upper boundaries).
    expect(
      await wasSymbolUnverified(readerFor('2026-08-04T11:59:55.000Z'), 'MYST.RO', savedAt),
    ).toBe(true)
    expect(
      await wasSymbolUnverified(readerFor('2026-08-04T12:01:00.000Z'), 'MYST.RO', savedAt),
    ).toBe(true)
    expect(asked[0]?.searchParams.get('where[at][greater_than_equal]')).toBe(
      '2026-08-04T11:59:55.000Z',
    )
    expect(asked[0]?.searchParams.get('where[at][less_than_equal]')).toBe(
      '2026-08-04T12:01:00.000Z',
    )

    // Outside window: 1ms too early or 1ms too late (or days later).
    expect(
      await wasSymbolUnverified(readerFor('2026-08-04T11:59:54.999Z'), 'MYST.RO', savedAt),
    ).toBe(false)
    expect(
      await wasSymbolUnverified(readerFor('2026-08-04T12:01:00.001Z'), 'MYST.RO', savedAt),
    ).toBe(false)
    expect(
      await wasSymbolUnverified(readerFor('2026-08-10T12:00:00.000Z'), 'MYST.RO', savedAt),
    ).toBe(false)

    // Missing savedAt returns false without querying CMS.
    const untouched = vi.fn()
    expect(await wasSymbolUnverified(fakeReader(untouched), 'MYST.RO', null)).toBe(false)
    expect(untouched).not.toHaveBeenCalled()
  })
})

describe('holdings route notices and safe split undo', () => {
  it('warns when a newly added holding symbol could not be verified during an upstream outage', async () => {
    const { context } = makeContext((input) => {
      const url = new URL(input)
      if (url.pathname === '/api/user-settings/mine') {
        return Response.json({ id: 1, baseCurrency: 'EUR', timeZone: 'UTC' })
      }
      if (url.pathname === '/api/holdings') {
        return Response.json({
          docs: [
            {
              id: 11,
              name: 'Mystery Co',
              kind: 'stock',
              valuation: 'price-feed',
              lifecycle: 'active',
              symbol: 'MYST.RO',
              quantity: 5,
              updatedAt: '2026-08-04T12:00:00.000Z',
            },
          ],
          hasNextPage: false,
        })
      }
      if (url.pathname === '/api/market/latest') {
        return Response.json({ prices: [], fxRates: [] })
      }
      if (url.pathname === '/api/price-fetch-log') {
        return Response.json({
          docs: [
            {
              id: 1,
              symbol: 'MYST.RO',
              source: 'cms',
              ok: false,
              at: '2026-08-04T12:00:01.000Z',
            },
          ],
        })
      }
      return Response.json({ docs: [], hasNextPage: false })
    })

    const request = new Request('https://portofoliu.app/holdings?saved=added&id=11', {
      headers: { Cookie: '__Host-payload-token=session' },
    })
    const loaderData = await holdingsLoader({
      request,
      url: new URL(request.url),
      params: {},
      context,
      pattern: '/holdings',
    })

    expect(loaderData.notice).toContain('Added Mystery Co.')
    expect(loaderData.notice).toContain(
      'MYST.RO could not be checked because price sources were unreachable',
    )
  })

  it('skips wasSymbolUnverified for delisted and closed holdings', async () => {
    const { context, cmsFetch } = makeContext((input) => {
      const url = new URL(input)
      if (url.pathname === '/api/user-settings/mine') {
        return Response.json({ id: 1, baseCurrency: 'EUR', timeZone: 'UTC' })
      }
      if (url.pathname === '/api/holdings') {
        return Response.json({
          docs: [
            {
              id: 12,
              name: 'Old Corp',
              kind: 'stock',
              valuation: 'price-feed',
              lifecycle: 'delisted',
              symbol: 'OLD',
              quantity: 5,
              updatedAt: '2026-08-04T12:00:00.000Z',
            },
            {
              id: 13,
              name: 'Closed Corp',
              kind: 'stock',
              valuation: 'price-feed',
              lifecycle: 'active',
              symbol: 'CLSD',
              quantity: 5,
              closedAt: '2026-08-01T00:00:00.000Z',
              updatedAt: '2026-08-04T12:00:00.000Z',
            },
          ],
          hasNextPage: false,
        })
      }
      if (url.pathname === '/api/market/latest') {
        return Response.json({ prices: [], fxRates: [] })
      }
      return Response.json({ docs: [], hasNextPage: false })
    })

    const delistedReq = new Request('https://portofoliu.app/holdings?saved=added&id=12', {
      headers: { Cookie: '__Host-payload-token=session' },
    })
    const delistedData = await holdingsLoader({
      request: delistedReq,
      url: new URL(delistedReq.url),
      params: {},
      context,
      pattern: '/holdings',
    })
    expect(delistedData.notice).toBe('Added Old Corp.')

    const closedReq = new Request('https://portofoliu.app/holdings?saved=updated&id=13', {
      headers: { Cookie: '__Host-payload-token=session' },
    })
    const closedData = await holdingsLoader({
      request: closedReq,
      url: new URL(closedReq.url),
      params: {},
      context,
      pattern: '/holdings',
    })
    expect(closedData.notice).toBe('Updated Closed Corp.')

    expect(cmsFetch.mock.calls.some(([url]) => String(url).includes('/api/price-fetch-log'))).toBe(
      false,
    )
  })

  it('bounds version-history concurrency to batches of 4 in the holdings loader', async () => {
    const splitAt = '2026-06-10T13:30:00.000Z'
    let inFlight = 0
    let maxInFlight = 0

    const { context } = makeContext(async (input) => {
      const url = new URL(input)
      if (url.pathname === '/api/user-settings/mine') {
        return Response.json({ id: 1, baseCurrency: 'EUR', timeZone: 'UTC' })
      }
      if (url.pathname === '/api/holdings') {
        return Response.json({
          docs: Array.from({ length: 9 }, (_, index) => ({
            id: index + 1,
            name: `Holding ${index + 1}`,
            kind: 'stock',
            valuation: 'price-feed',
            lifecycle: 'active',
            symbol: 'NVDA',
            quantity: 50,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-06-15T00:00:00.000Z',
            splitDecisions: { [splitAt]: 'applied' },
          })),
          hasNextPage: false,
        })
      }
      if (url.pathname === '/api/market/latest') {
        return Response.json({
          prices: [
            {
              symbol: 'NVDA',
              price: 120,
              currency: 'USD',
              fetchedAt: '2026-06-15T08:00:00.000Z',
              checkedAt: '2026-06-15T08:00:00.000Z',
              splitAt,
              splitRatio: 10,
            },
          ],
          fxRates: [],
        })
      }
      if (url.pathname === '/api/holdings/versions') {
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        await new Promise((resolve) => setTimeout(resolve, 5))
        inFlight -= 1
        return Response.json({
          docs: [
            { version: { quantity: 50, splitDecisions: { [splitAt]: 'applied' } } },
            { version: { quantity: 5, splitDecisions: {} } },
          ],
        })
      }
      return Response.json({ docs: [], hasNextPage: false })
    })

    const request = new Request('https://portofoliu.app/holdings', {
      headers: { Cookie: '__Host-payload-token=session' },
    })
    const loaderData = await holdingsLoader({
      request,
      url: new URL(request.url),
      params: {},
      context,
      pattern: '/holdings',
    })

    expect(loaderData.splits).toHaveLength(9)
    expect(maxInFlight).toBeLessThanOrEqual(4)
  })

  it('refuses split-undo in the action when quantity was edited after the split was applied', async () => {
    const splitAt = '2026-06-10T13:30:00.000Z'
    const { context, cmsFetch } = makeContext((input) => {
      const url = new URL(input)
      if (url.pathname === '/api/holdings/7') {
        return Response.json({
          id: 7,
          name: 'Nvidia',
          kind: 'stock',
          valuation: 'price-feed',
          lifecycle: 'active',
          symbol: 'NVDA',
          quantity: 60,
          updatedAt: '2026-06-15T09:00:00.000Z',
          splitDecisions: { [splitAt]: 'applied' },
        })
      }
      if (url.pathname === '/api/market/latest') {
        return Response.json({
          prices: [
            {
              symbol: 'NVDA',
              price: 120,
              currency: 'USD',
              fetchedAt: '2026-06-15T08:00:00.000Z',
              checkedAt: '2026-06-15T08:00:00.000Z',
              splitAt,
              splitRatio: 10,
            },
          ],
          fxRates: [],
        })
      }
      if (url.pathname === '/api/holdings/versions') {
        return Response.json({
          docs: [
            { version: { quantity: 60, splitDecisions: { [splitAt]: 'applied' } } },
            { version: { quantity: 50, splitDecisions: { [splitAt]: 'applied' } } },
            { version: { quantity: 5, splitDecisions: {} } },
          ],
        })
      }
      return Response.json({ docs: [] })
    })

    const request = new Request('https://portofoliu.app/holdings', {
      method: 'POST',
      headers: {
        Cookie: '__Host-payload-token=session',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ id: '7', splitAt, intent: 'split-undo' }),
    })
    const result = await holdingsAction({
      request,
      url: new URL(request.url),
      params: {},
      context,
      pattern: '/holdings',
    })

    expect(result).toMatchObject({
      init: { status: 400 },
      data: {
        error: expect.stringContaining('quantity changed after the split was applied'),
      },
    })
    expect(cmsFetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
  })

  it('fails closed on split-undo when version history fails to load or is evicted, and refuses zero-rounding apply', async () => {
    const splitAt = '2026-06-10T13:30:00.000Z'
    const failedUndo = makeContext((input) => {
      const url = new URL(input)
      if (url.pathname === '/api/holdings/7') {
        return Response.json({
          id: 7,
          name: 'Nvidia',
          kind: 'stock',
          valuation: 'price-feed',
          lifecycle: 'active',
          symbol: 'NVDA',
          quantity: 50,
          updatedAt: '2026-06-15T09:00:00.000Z',
          splitDecisions: { [splitAt]: 'applied' },
        })
      }
      if (url.pathname === '/api/market/latest') {
        return Response.json({
          prices: [
            {
              symbol: 'NVDA',
              price: 120,
              currency: 'USD',
              fetchedAt: '2026-06-15T08:00:00.000Z',
              checkedAt: '2026-06-15T08:00:00.000Z',
              splitAt,
              splitRatio: 10,
            },
          ],
          fxRates: [],
        })
      }
      if (url.pathname === '/api/holdings/versions') {
        return new Response('unavailable', { status: 503 })
      }
      return Response.json({ docs: [] })
    })

    const undoRequest = new Request('https://portofoliu.app/holdings', {
      method: 'POST',
      headers: {
        Cookie: '__Host-payload-token=session',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ id: '7', splitAt, intent: 'split-undo' }),
    })
    const undoResult = await holdingsAction({
      request: undoRequest,
      url: new URL(undoRequest.url),
      params: {},
      context: failedUndo.context,
      pattern: '/holdings',
    })
    expect(undoResult).toMatchObject({
      init: { status: 400 },
      data: { error: expect.stringContaining('Edit the holding’s quantity by hand instead.') },
    })
    expect(failedUndo.cmsFetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)

    const reverseApply = makeContext((input) => {
      const url = new URL(input)
      if (url.pathname === '/api/holdings/8') {
        return Response.json({
          id: 8,
          name: 'Micro Co',
          kind: 'stock',
          valuation: 'price-feed',
          lifecycle: 'active',
          symbol: 'MICR',
          quantity: 0.000_000_01,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          splitDecisions: {},
        })
      }
      if (url.pathname === '/api/market/latest') {
        return Response.json({
          prices: [
            {
              symbol: 'MICR',
              price: 10,
              currency: 'USD',
              fetchedAt: '2026-06-15T08:00:00.000Z',
              checkedAt: '2026-06-15T08:00:00.000Z',
              splitAt,
              splitRatio: 0.1,
            },
          ],
          fxRates: [],
        })
      }
      return Response.json({ docs: [] })
    })

    const applyRequest = new Request('https://portofoliu.app/holdings', {
      method: 'POST',
      headers: {
        Cookie: '__Host-payload-token=session',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        id: '8',
        splitAt,
        quantity: String(0.000_000_01),
        intent: 'split-apply',
      }),
    })
    const applyResult = await holdingsAction({
      request: applyRequest,
      url: new URL(applyRequest.url),
      params: {},
      context: reverseApply.context,
      pattern: '/holdings',
    })
    expect(applyResult).toMatchObject({
      init: { status: 400 },
      data: { error: expect.stringContaining('round the holding’s quantity down to 0') },
    })
    expect(reverseApply.cmsFetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(
      false,
    )
  })
})
