import type { NetWorthPrice } from '@portfolio/shared'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoutesStub, RouterContextProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { CmsReader } from '../app/lib/cms-read.server'
import { cloudflareContext } from '../app/lib/context'
import { savedNoticeFor, shapeResearchDetail } from '../app/lib/research-detail'
import { readRevisionTimeline } from '../app/lib/research-revisions.server'
import ResearchDetail, { loader as researchDetailLoader } from '../app/routes/research.$id'

const NOW = new Date('2026-08-04T12:00:00.000Z')

const quoteOf = (checkedAt: string, fetchedAt = '2026-08-04T10:30:00.000Z'): NetWorthPrice => ({
  symbol: 'ASML.AS',
  price: 1200,
  currency: 'EUR',
  fetchedAt,
  checkedAt,
  source: 'yahoo',
})

const DOC = {
  id: 1,
  company: 'ASML Holding',
  ticker: 'ASML',
  quoteSymbol: 'ASML.AS',
  status: 'researching',
  intrinsicValue: { valuePerShare: 1600, currency: 'EUR' },
}

describe('shapeResearchDetail staleness', () => {
  it('preserves checkedAt and flags a quote older than priceStaleAfterMinutes', () => {
    const stale = shapeResearchDetail('1', DOC, quoteOf('2026-08-04T10:59:00.000Z'), 'point', {
      staleAfterMinutes: 60,
      now: NOW,
    })
    expect(stale.quote).toEqual({
      price: 1200,
      currency: 'EUR',
      fetchedAt: '2026-08-04T10:30:00.000Z',
      checkedAt: '2026-08-04T10:59:00.000Z',
      stale: true,
    })

    const fresh = shapeResearchDetail('1', DOC, quoteOf('2026-08-04T11:30:00.000Z'), 'point', {
      staleAfterMinutes: 60,
      now: NOW,
    })
    expect(fresh.quote?.stale).toBe(false)
    expect(fresh.quote?.checkedAt).toBe('2026-08-04T11:30:00.000Z')
  })

  it('does not mark a closed market quote stale when checkedAt was confirmed recently', () => {
    const confirmed = shapeResearchDetail(
      '1',
      DOC,
      quoteOf('2026-08-04T11:30:00.000Z', '2026-07-31T15:35:00.000Z'),
      'point',
      { staleAfterMinutes: 60, now: NOW },
    )
    expect(confirmed.quote?.stale).toBe(false)
  })
})

describe('savedNoticeFor unverified symbol warning', () => {
  it('keeps normal save copy unchanged when the symbol was verified', () => {
    expect(savedNoticeFor(new URLSearchParams('saved=added'), 'ASML Holding', false)).toBe(
      'Filed ASML Holding.',
    )
    expect(savedNoticeFor(new URLSearchParams('saved=updated'), 'ASML Holding', false)).toBe(
      'Saved ASML Holding.',
    )
  })

  it('appends a clear warning when the symbol could not be verified during an outage', () => {
    expect(
      savedNoticeFor(new URLSearchParams('saved=added'), 'ASML Holding', false, 'ASML.AS'),
    ).toContain('ASML.AS could not be checked because price sources were unreachable')
    expect(
      savedNoticeFor(new URLSearchParams('saved=updated'), 'ASML Holding', false, 'ASML.AS'),
    ).toContain('Saved ASML Holding.')
  })
})

describe('readRevisionTimeline settings reuse', () => {
  it('skips a duplicate /api/user-settings/mine read when settings are already provided', async () => {
    const read = vi.fn((path: string) => {
      if (path.startsWith('/api/research/versions')) {
        return Promise.resolve({ docs: [], hasNextPage: false })
      }
      throw new Error(`unexpected read: ${path}`)
    })
    const cms: CmsReader = {
      fetch: vi.fn(),
      read,
      readMaybe: vi.fn(),
    }

    await readRevisionTimeline(cms, {
      id: '1',
      ownerId: 7,
      quoteSymbol: 'ASML.AS',
      currency: 'EUR',
      settings: { anchoringStreakThreshold: 3, anchoringFlagEnabled: true },
    })

    expect(read).toHaveBeenCalledTimes(1)
    expect(read.mock.calls[0]?.[0]).toContain('/api/research/versions')
  })
})

describe('research detail route loader and rendering', () => {
  it('reads user settings once and renders QuoteStaleFlag when the quote is stale', async () => {
    const paths: string[] = []
    const cmsFetch = vi.fn((input: string) => {
      const url = new URL(input)
      paths.push(url.pathname)
      if (url.pathname === '/api/research/1') {
        return Promise.resolve(
          Response.json({
            ...DOC,
            owner: 7,
            updatedAt: '2026-08-04T11:59:00.000Z',
          }),
        )
      }
      if (url.pathname === '/api/user-settings/mine') {
        return Promise.resolve(
          Response.json({
            id: 1,
            baseCurrency: 'EUR',
            priceStaleAfterMinutes: 60,
            fxStaleAfterHours: 36,
            manualValueStaleAfterDays: 180,
            ledgerUpsideBasis: 'point',
            anchoringStreakThreshold: 3,
            anchoringFlagEnabled: true,
            timeZone: 'UTC',
          }),
        )
      }
      if (url.pathname === '/api/market/latest') {
        return Promise.resolve(
          Response.json({
            prices: [
              {
                symbol: 'ASML.AS',
                price: 1200,
                currency: 'EUR',
                fetchedAt: '2026-01-01T10:00:00.000Z',
                checkedAt: '2026-01-01T10:00:00.000Z',
                source: 'yahoo',
              },
            ],
            fxRates: [],
          }),
        )
      }
      return Promise.resolve(Response.json({ docs: [], hasNextPage: false }))
    })

    const context = new RouterContextProvider()
    context.set(cloudflareContext, {
      env: { CMS: { fetch: cmsFetch } } as unknown as Env,
      ctx: { waitUntil: vi.fn() } as unknown as ExecutionContext,
    })

    const request = new Request('https://portofoliu.app/research/1', {
      headers: { Cookie: '__Host-payload-token=session' },
    })
    const loaderData = await researchDetailLoader({
      request,
      url: new URL(request.url),
      params: { id: '1' },
      context,
      pattern: '/research/:id',
    })

    expect(paths.filter((path) => path === '/api/user-settings/mine')).toHaveLength(1)
    expect(loaderData.quote?.stale).toBe(true)

    const Stub = createRoutesStub([
      {
        path: '/research/1',
        Component: () =>
          createElement(ResearchDetail, {
            loaderData,
            params: { id: '1' },
            matches: [] as never,
          }),
      },
    ])
    const html = renderToStaticMarkup(createElement(Stub, { initialEntries: ['/research/1'] }))
    expect(html).toContain('not refreshed since')
    expect(html).toContain('1 Jan, 10:00')
  })
})
