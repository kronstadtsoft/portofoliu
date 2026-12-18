import type { McpServer } from '@modelcontextprotocol/server'
import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { serverWithGrant } from '../src/server'
import { type Answer, type Call, fakeCms, page, type Reply } from './fakes/cms'
import { called, jsonOf, KEY, toolsAnswering } from './fakes/server'

const READ_TOOLS = [
  'portfolio_summary',
  'net_worth_history',
  'list_accounts',
  'list_holdings',
  'list_fx_rates',
  'list_price_log',
  'list_research',
  'list_alerts',
]

const WRITE_TOOLS = [
  'upsert_holding',
  'upsert_account',
  'record_research_note',
  'manage_alert',
  'delete_alert',
]

const NOW = '2026-08-07T09:00:00.000Z'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

const settings = {
  baseCurrency: 'EUR',
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
}

const holdingRow = {
  id: 1,
  name: 'ASML',
  account: 3,
  kind: 'stock',
  valuation: 'price-feed',
  symbol: 'ASML.AS',
  quantity: 10,
  unitMultiplier: 1,
  closedAt: null,
}

const cashRow = {
  id: 2,
  name: 'Current account',
  account: 3,
  kind: 'cash',
  valuation: 'manual',
  quantity: 1,
  manualValue: { amount: 5000, currency: 'RON', asOf: NOW },
  closedAt: null,
}

const priceRow = {
  id: 9,
  symbol: 'ASML.AS',
  price: 800,
  currency: 'EUR',
  source: 'yahoo',
  fetchedAt: NOW,
  checkedAt: NOW,
}

const fxRow = {
  id: 4,
  base: 'EUR',
  quote: 'RON',
  rate: 5,
  fetchedAt: NOW,
  checkedAt: NOW,
}

const portfolioAnswer: Answer = (call: Call): Reply => {
  if (call.path === '/api/user-settings/mine') {
    return { body: settings }
  }

  if (call.path === '/api/holdings') {
    return page([holdingRow, cashRow])
  }

  if (call.path === MARKET_LATEST_PATH) {
    return { body: { prices: [priceRow], fxRates: [fxRow] } }
  }

  if (call.path === '/api/snapshots') {
    return page([
      {
        id: 1,
        date: '2026-08-06T00:00:00.000Z',
        baseCurrency: 'EUR',
        totalValue: 8000,
        updatedAt: '2026-08-06T21:40:07.000Z',
      },
    ])
  }

  return page([])
}

const registered = (server: McpServer, name: string): boolean =>
  server.toolInputSchemaJson(name) !== undefined

describe('scope gating', () => {
  const cms = fakeCms(() => page([])).fetcher

  it('shows a read connection the read tools and none of the write tools', () => {
    const server = serverWithGrant(cms, { key: KEY, keyId: 1, scope: 'read' })

    for (const name of READ_TOOLS) {
      expect(registered(server, name), name).toBe(true)
    }

    for (const name of WRITE_TOOLS) {
      expect(registered(server, name), name).toBe(false)
    }
  })

  it('shows a read-write connection both sets', () => {
    const server = serverWithGrant(cms, { key: KEY, keyId: 1, scope: 'read-write' })

    for (const name of [...READ_TOOLS, ...WRITE_TOOLS]) {
      expect(registered(server, name), name).toBe(true)
    }
  })

  it('registers nothing at all when the request carries no grant', () => {
    const server = serverWithGrant(cms, null)

    for (const name of [...READ_TOOLS, ...WRITE_TOOLS]) {
      expect(registered(server, name), name).toBe(false)
    }
  })
})

describe('the keyed surface', () => {
  it('presents the grant key and the member surface, and never the front-door secret', async () => {
    const { cms, tools } = toolsAnswering(portfolioAnswer)

    await called(tools, 'list_accounts')

    expect(cms.calls[0]?.authorization).toBe(`Bearer ${KEY}`)
    expect(cms.calls[0]?.surface).toBe('member')
    expect(cms.calls[0]?.frontDoor).toBeNull()
  })
})

describe('portfolio_summary', () => {
  it('totals every position in the base currency and says what could not be valued', async () => {
    const { tools } = toolsAnswering(portfolioAnswer)
    const summary = jsonOf(await called(tools, 'portfolio_summary')) as Record<string, unknown>

    expect(summary['baseCurrency']).toBe('EUR')
    expect(summary['netWorth']).toBe(9000)
    expect(summary['valuedCount']).toBe(2)
    expect(summary['unvaluedCount']).toBe(0)
    expect(summary['byKind']).toEqual([
      { kind: 'stock', value: 8000, sharePct: 88.89 },
      { kind: 'cash', value: 1000, sharePct: 11.11 },
    ])
  })
})

describe('list_holdings', () => {
  it('pairs every value with its currency, its price and when that price was fetched', async () => {
    const { tools } = toolsAnswering(portfolioAnswer)
    const answer = jsonOf(await called(tools, 'list_holdings')) as {
      baseCurrency: string
      rows: Record<string, unknown>[]
      truncated: boolean
    }

    expect(answer.truncated).toBe(false)
    expect(answer.baseCurrency).toBe('EUR')
    expect(answer.rows[0]).toMatchObject({
      id: 1,
      symbol: 'ASML.AS',
      value: 8000,
      nativeCurrency: 'EUR',
      unitPrice: 800,
      pricedAt: NOW,
      priceCheckedAt: NOW,
      priceSource: 'yahoo',
    })
    expect(answer.rows[1]).toMatchObject({ id: 2, value: 1000, nativeCurrency: 'RON', fxRate: 0.2 })
  })

  it('says so when the page did not reach the end of the ledger', async () => {
    const { tools } = toolsAnswering((call) =>
      call.path === '/api/holdings' ? page([holdingRow], 42) : portfolioAnswer(call),
    )
    const answer = jsonOf(await called(tools, 'list_holdings', { limit: 1 })) as {
      truncated: boolean
      total: number
      note: string
    }

    expect(answer.truncated).toBe(true)
    expect(answer.total).toBe(42)
    expect(answer.note).toContain('Rows 1 to 1 of 42')
  })

  it('leaves closed positions out unless asked for them', async () => {
    const closed = { ...holdingRow, id: 5, closedAt: '2026-01-01T00:00:00.000Z' }
    const { tools } = toolsAnswering((call) => {
      if (call.path !== '/api/holdings') {
        return portfolioAnswer(call)
      }
      const openOnly = call.search.get('where[closedAt][exists]') === 'false'
      const rows = openOnly ? [holdingRow] : [holdingRow, closed]

      return page(rows)
    })
    const open = jsonOf(await called(tools, 'list_holdings')) as { rows: { id: number }[] }
    const all = jsonOf(await called(tools, 'list_holdings', { includeClosed: true })) as {
      rows: { id: number }[]
    }

    expect(open.rows.map((row) => row.id)).toEqual([1])
    expect(all.rows.map((row) => row.id)).toEqual([1, 5])
  })
})

describe('list_research', () => {
  it('carries the effective valuation and the buy zone, and marks a stale zone', async () => {
    const { tools } = toolsAnswering(() =>
      page([
        {
          id: 3,
          company: 'Sanofi',
          quoteSymbol: 'SNN.RO',
          status: 'researching',
          intrinsicValue: { valuePerShare: 42, currency: 'RON' },
          buyZone: { low: 30, high: 35, currency: 'RON', stale: true },
        },
      ]),
    )
    const answer = jsonOf(await called(tools, 'list_research')) as {
      rows: Record<string, unknown>[]
    }

    expect(answer.rows[0]).toMatchObject({
      company: 'Sanofi',
      effectiveValuePerShare: 42,
      effectiveValueBasis: 'point',
      buyZone: { low: 30, high: 35, currency: 'RON', stale: true },
    })
  })
})

describe('list_alerts', () => {
  const rule = { id: 1, research: 2, rule: 'crosses-below', threshold: 30, currency: 'RON' }

  const event = {
    id: 4,
    alert: 1,
    firedAt: NOW,
    message: 'SNN.RO crossed below RON 30.',
    price: 29.5,
    currency: 'RON',
  }

  it('returns the rules and the recent events as two named, separately paged sets', async () => {
    const { tools } = toolsAnswering((call) =>
      call.path === '/api/alert-events' ? page([event]) : page([rule]),
    )
    const answer = jsonOf(await called(tools, 'list_alerts')) as {
      alerts: { rows: Record<string, unknown>[] }
      recentEvents: { rows: Record<string, unknown>[] }
    }

    expect(answer.alerts.rows[0]).toMatchObject({ id: 1, researchId: 2, rule: 'crosses-below' })
    expect(answer.recentEvents.rows[0]).toMatchObject({ id: 4, alertId: 1, firedAt: NOW })
  })

  it('spends no operation on events when none were asked for', async () => {
    const { cms, tools } = toolsAnswering(() => page([rule]))

    await called(tools, 'list_alerts', { eventLimit: 0 })

    expect(cms.calls.map((call) => call.path)).toEqual(['/api/alerts'])
  })
})
