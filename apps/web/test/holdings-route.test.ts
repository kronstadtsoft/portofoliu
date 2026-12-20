import { RouterContextProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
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
        return Response.json({ docs: [{ id: 1, symbol: 'MYST.RO', source: 'cms', ok: false }] })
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

  it('does not claim a price is on its way when a delisted holding is added', async () => {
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

    const request = new Request('https://portofoliu.app/holdings?saved=added&id=12', {
      headers: { Cookie: '__Host-payload-token=session' },
    })
    const loaderData = await holdingsLoader({
      request,
      url: new URL(request.url),
      params: {},
      context,
      pattern: '/holdings',
    })

    expect(loaderData.notice).toBe('Added Old Corp.')
    expect(cmsFetch.mock.calls.some(([url]) => String(url).includes('/api/price-fetch-log'))).toBe(
      false,
    )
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
})
