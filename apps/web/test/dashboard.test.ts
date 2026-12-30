import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoutesStub, RouterContextProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { cloudflareContext } from '../app/lib/context'
import type { RefreshResult } from '../app/lib/portfolio.server'
import Dashboard, { loader as dashboardLoader } from '../app/routes/dashboard'

const NOW_ISO = new Date().toISOString()

function loadDashboard(options: {
  holdings: readonly Record<string, unknown>[]
  prices?: readonly Record<string, unknown>[]
}) {
  const cmsFetch = vi.fn((input: string) => {
    const url = new URL(input)
    if (url.pathname === '/api/user-settings/mine') {
      return Promise.resolve(
        Response.json({
          id: 1,
          baseCurrency: 'EUR',
          priceStaleAfterMinutes: 120,
          fxStaleAfterHours: 36,
          manualValueStaleAfterDays: 180,
          timeZone: 'UTC',
        }),
      )
    }
    if (url.pathname === '/api/holdings') {
      return Promise.resolve(Response.json({ docs: options.holdings, hasNextPage: false }))
    }
    if (url.pathname === '/api/market/latest') {
      return Promise.resolve(Response.json({ prices: options.prices ?? [], fxRates: [] }))
    }
    return Promise.resolve(Response.json({ docs: [], hasNextPage: false }))
  })

  const context = new RouterContextProvider()
  context.set(cloudflareContext, {
    env: { CMS: { fetch: cmsFetch } } as unknown as Env,
    ctx: { waitUntil: vi.fn() } as unknown as ExecutionContext,
  })

  const request = new Request('https://portofoliu.app/', {
    headers: { Cookie: '__Host-payload-token=session' },
  })
  return dashboardLoader({
    request,
    url: new URL(request.url),
    params: {},
    context,
    pattern: '/',
  })
}

function renderDashboard(
  loaderData: Awaited<ReturnType<typeof dashboardLoader>>,
  actionData?: RefreshResult,
): string {
  const Stub = createRoutesStub([
    {
      path: '/',
      Component: () =>
        createElement(Dashboard, {
          loaderData,
          ...(actionData === undefined ? {} : { actionData }),
          params: {},
          matches: [] as never,
        }),
    },
  ])
  return renderToStaticMarkup(createElement(Stub, { initialEntries: ['/'] }))
}

describe('Dashboard surfacing', () => {
  it('renders confirmation on ok refresh, warning on partial, and alert on failed', async () => {
    const loaderData = await loadDashboard({
      holdings: [
        {
          id: 1,
          name: 'Cash',
          kind: 'cash',
          valuation: 'manual',
          lifecycle: 'active',
          quantity: 1,
          manualValue: { amount: 1000, currency: 'EUR', asOf: NOW_ISO },
        },
      ],
    })

    const okHtml = renderDashboard(loaderData, { state: 'ok', message: 'Prices refreshed.' })
    expect(okHtml).toContain('Prices refreshed.')
    expect(okHtml).not.toContain('role="alert"')

    const partialHtml = renderDashboard(loaderData, {
      state: 'partial',
      message: 'The refresh ran, but could not price SNN.RO.',
    })
    expect(partialHtml).toContain('SNN.RO')
    expect(partialHtml).not.toContain('role="alert"')

    const failedHtml = renderDashboard(loaderData, {
      state: 'failed',
      message: 'The price refresh timed out.',
    })
    expect(failedHtml).toContain('The price refresh timed out.')
    expect(failedHtml).toContain('role="alert"')
  })

  it('surfaces suspended and undated-manual-value warnings on valued holdings', async () => {
    const loaderData = await loadDashboard({
      holdings: [
        {
          id: 1,
          name: 'Halted Co',
          kind: 'stock',
          valuation: 'price-feed',
          lifecycle: 'suspended',
          symbol: 'HALT',
          quantity: 10,
          unitMultiplier: 1,
        },
        {
          id: 2,
          name: 'Undated Flat',
          kind: 'real-estate',
          valuation: 'manual',
          lifecycle: 'active',
          quantity: 1,
          manualValue: { amount: 150_000, currency: 'EUR', asOf: null },
        },
      ],
      prices: [
        {
          symbol: 'HALT',
          price: 50,
          currency: 'EUR',
          fetchedAt: NOW_ISO,
          checkedAt: NOW_ISO,
          source: 'yahoo',
        },
      ],
    })

    expect(loaderData.empty).toBe(false)
    if (loaderData.empty) {
      return
    }
    expect(loaderData.rows.find((row) => row.id === 1)?.warning).toBe('trading suspended')
    expect(loaderData.rows.find((row) => row.id === 2)?.warning).toBe('undated manual value')

    const html = renderDashboard(loaderData)
    expect(html).toContain('trading suspended')
    expect(html).toContain('undated manual value')
    expect(html).not.toContain('Unvalued: trading suspended')
    expect(html).not.toContain('Unvalued: undated manual value')
  })

  it('shows a pending stock split banner linking to /holdings and ignores delisted or applied splits', async () => {
    const splitAt = '2026-06-10T13:30:00.000Z'
    const loaderData = await loadDashboard({
      holdings: [
        {
          id: 1,
          name: 'Nvidia',
          kind: 'stock',
          valuation: 'price-feed',
          lifecycle: 'active',
          symbol: 'NVDA',
          quantity: 5,
          createdAt: '2026-01-01T00:00:00.000Z',
          splitDecisions: {},
          splitRatios: {},
        },
        {
          id: 2,
          name: 'Delisted Nvidia',
          kind: 'stock',
          valuation: 'price-feed',
          lifecycle: 'delisted',
          symbol: 'NVDA',
          quantity: 5,
          createdAt: '2026-01-01T00:00:00.000Z',
          splitDecisions: {},
          splitRatios: {},
        },
        {
          id: 3,
          name: 'Already Adjusted',
          kind: 'stock',
          valuation: 'price-feed',
          lifecycle: 'active',
          symbol: 'AAPL',
          quantity: 40,
          createdAt: '2026-01-01T00:00:00.000Z',
          splitDecisions: { [splitAt]: 'applied' },
        },
      ],
      prices: [
        {
          symbol: 'NVDA',
          price: 120,
          currency: 'EUR',
          fetchedAt: NOW_ISO,
          checkedAt: NOW_ISO,
          splitAt,
          splitRatio: 10,
          source: 'yahoo',
        },
        {
          symbol: 'AAPL',
          price: 200,
          currency: 'EUR',
          fetchedAt: NOW_ISO,
          checkedAt: NOW_ISO,
          splitAt,
          splitRatio: 4,
          source: 'yahoo',
        },
      ],
    })

    expect(loaderData.empty).toBe(false)
    if (loaderData.empty) {
      return
    }
    expect(loaderData.pendingSplits).toHaveLength(1)
    expect(loaderData.pendingSplits[0]?.symbol).toBe('NVDA')

    const html = renderDashboard(loaderData)
    expect(html).toContain('Stock split to review')
    expect(html).toContain('NVDA split 10-for-1')
    expect(html).toContain('href="/holdings"')
  })
})
