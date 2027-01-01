import { lexicalFromText, MARKET_LATEST_PATH, MCP_ORIGIN } from '@portfolio/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mcpHandler } from '../src/server'
import { executionContext } from './fakes/bindings'
import { type Answer, type Call, fakeCms, page, type Reply, written } from './fakes/cms'
import { called, KEY, recordingTools, toolsAnswering } from './fakes/server'

const NOW = '2026-08-07T12:15:03.000Z'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

const BOUGHT = {
  id: 80,
  holding: 1,
  type: 'buy',
  date: '2026-07-01T00:00:00.000Z',
  quantity: 10,
  amount: 1900,
  currency: 'USD',
  changesHolding: true,
  createdAt: '2026-07-01T09:00:00.000Z',
}

const populatedCms: Answer = (call: Call): Reply => {
  if (call.method === 'DELETE' && call.path === '/api/alerts/1') {
    return written({ id: 1, research: 9, rule: 'crosses-below', threshold: 30, currency: 'EUR' })
  }

  if (call.method === 'POST' || call.method === 'PATCH') {
    if (call.path === '/api/holdings/import') {
      const line = { row: 1, name: 'AAPL', symbol: 'AAPL', action: 'unchanged', holdingId: 1 }
      return { body: { lines: [line], notListed: [], outcomes: null, planKey: 'a'.repeat(64) } }
    }
    if (call.path.startsWith('/api/holdings')) {
      return written({
        id: 1,
        name: 'Apple',
        kind: 'stock',
        valuation: 'price-feed',
        symbol: 'AAPL',
      })
    }
    if (call.path.startsWith('/api/accounts')) {
      return written({ id: 2, name: 'Broker', type: 'broker', currency: 'EUR', archived: false })
    }
    if (call.path.startsWith('/api/research')) {
      return written({ id: 9, company: 'ASML', quoteSymbol: 'ASML.AS', status: 'owned' })
    }
    if (call.path.startsWith('/api/events')) {
      return written({ id: 51, date: '2026-09-01', title: 'Review ASML', type: 'checkpoint' })
    }
    if (call.path === '/api/user-settings/4') {
      return written({ id: 4, allocationTargets: { equities: 60, bonds: 40 } })
    }
    if (call.path === '/api/transactions') {
      return written(BOUGHT)
    }
    if (call.path.startsWith('/api/alerts')) {
      return written({ id: 1, research: 9, rule: 'crosses-below', threshold: 30, currency: 'EUR' })
    }
  }

  if (call.path === '/api/user-settings/mine') {
    return {
      body: {
        id: 4,
        baseCurrency: 'EUR',
        priceStaleAfterMinutes: 120,
        fxStaleAfterHours: 36,
        manualValueStaleAfterDays: 180,
      },
    }
  }

  if (call.path === '/api/accounts') {
    return page([{ id: 2, name: 'Broker', type: 'broker', currency: 'EUR', archived: false }])
  }

  if (call.path === '/api/holdings') {
    return page([
      {
        id: 1,
        name: 'Apple',
        account: 2,
        kind: 'stock',
        valuation: 'price-feed',
        symbol: 'AAPL',
        quantity: 10,
        unitMultiplier: 1,
        closedAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        splitDecisions: {},
        splitRatios: {},
      },
    ])
  }

  if (call.path === MARKET_LATEST_PATH) {
    return {
      body: {
        prices: [
          {
            id: 10,
            symbol: 'AAPL',
            price: 200,
            currency: 'USD',
            source: 'yahoo',
            fetchedAt: NOW,
            checkedAt: NOW,
            splitAt: '2026-06-01T00:00:00.000Z',
            splitRatio: 2,
          },
        ],
        fxRates: [
          { id: 20, base: 'EUR', quote: 'USD', rate: 1.15, fetchedAt: NOW, checkedAt: NOW },
        ],
      },
    }
  }

  if (call.path === '/api/snapshots') {
    return page([
      {
        id: 30,
        date: '2026-08-06T00:00:00.000Z',
        baseCurrency: 'EUR',
        totalValue: 1700,
        unvaluedCount: 0,
        updatedAt: NOW,
      },
    ])
  }

  if (call.path === '/api/price-fetch-log') {
    return page([
      {
        id: 40,
        symbol: 'AAPL',
        source: 'yahoo',
        ok: true,
        message: 'fetched',
        at: NOW,
      },
    ])
  }

  if (call.path === '/api/research') {
    return page([{ id: 9, company: 'ASML', quoteSymbol: 'ASML.AS', status: 'owned' }])
  }

  if (call.path === '/api/research/9') {
    return {
      body: {
        id: 9,
        company: 'ASML',
        quoteSymbol: 'ASML.AS',
        status: 'owned',
        updatedAt: NOW,
        checklistItems: [{ id: 'a', key: 'moat', label: 'Moat', checked: false }],
        thesis: lexicalFromText('Durable moat.'),
        bullCase: null,
        bearCase: null,
      },
    }
  }

  if (call.path === '/api/events') {
    return page([{ id: 50, date: '2026-08-10T00:00:00.000Z', title: 'Earnings', type: 'earnings' }])
  }

  if (call.path === '/api/transactions') {
    return page([BOUGHT])
  }

  if (call.path === '/api/policies') {
    return page([
      { id: 70, title: 'Rules', status: 'current', body: lexicalFromText('Buy slowly.') },
    ])
  }

  if (call.path === '/api/alerts') {
    return page([{ id: 1, research: 9, rule: 'crosses-below', threshold: 30, currency: 'EUR' }])
  }

  if (call.path === '/api/alert-events') {
    return page([
      { id: 60, alert: 1, firedAt: NOW, message: 'Crossed below 30.', price: 29, currency: 'EUR' },
    ])
  }

  return page([])
}

const TOOL_CALLS: Readonly<Record<string, Record<string, unknown>>> = {
  portfolio_summary: {},
  net_worth_history: {},
  net_worth_change: {},
  list_accounts: {},
  list_holdings: {},
  list_transactions: {},
  holding_return: { holdingId: 1 },
  portfolio_return: {},
  portfolio_exposure: {},
  dividends_to_record: {},
  expected_income: {},
  list_fx_rates: {},
  list_price_log: {},
  list_research: {},
  get_research_note: { id: 9 },
  get_methodology: {},
  list_calendar: {},
  list_alerts: {},
  upsert_holding: { name: 'Apple', valuation: 'price-feed', symbol: 'AAPL' },
  import_holdings: { rows: [{ symbol: 'AAPL', quantity: 10 }] },
  import_transactions: {
    rows: [{ holdingId: 1, type: 'dividend', date: '2026-07-01', amount: 12, currency: 'USD' }],
  },
  record_transaction: {
    holdingId: 1,
    type: 'buy',
    date: '2026-07-01',
    quantity: 10,
    amount: 1900,
    currency: 'USD',
    changesHolding: true,
  },
  upsert_account: { name: 'Broker', currency: 'EUR' },
  record_research_note: { company: 'ASML', quoteSymbol: 'ASML.AS' },
  log_research_update: { id: 9, note: 'Orders beat.', date: '2026-08-07' },
  answer_checklist: { id: 9, items: [{ key: 'moat', checked: true }] },
  set_allocation_targets: { targets: { equities: 60, bonds: 40 } },
  upsert_calendar_event: { title: 'Review ASML', date: '2026-09-01', type: 'checkpoint' },
  manage_alert: { researchId: 9, rule: 'crosses-below', threshold: 30, currency: 'EUR' },
  delete_alert: { id: 1, confirm: true },
}

const wireCall = async (
  name: string,
  args: Record<string, unknown>,
  answer: Answer = populatedCms,
) => {
  const env = { CMS: fakeCms(answer).fetcher } as unknown as Env
  const response = await mcpHandler.fetch(
    new Request(`${MCP_ORIGIN}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'tools/call',
        'Mcp-Name': name,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name,
          arguments: args,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    }),
    env,
    executionContext({ key: KEY, keyId: 1, scope: 'read-write' }),
  )

  return response.json<{
    result: { isError?: boolean; structuredContent?: unknown; content: { text: string }[] }
  }>()
}

describe('every registered MCP tool conforms to its declared outputSchema', () => {
  it('covers every registered tool and declares an outputSchema on each', () => {
    const registered = recordingTools('read-write')

    expect([...registered.keys()].sort()).toEqual(Object.keys(TOOL_CALLS).sort())

    for (const [name, tool] of registered) {
      expect(tool.outputSchema, `${name} must declare outputSchema`).toBeDefined()
    }
  })

  it.each(Object.entries(TOOL_CALLS))(
    '%s returns structuredContent matching its Zod outputSchema locally and on the wire',
    async (name, args) => {
      const { tools } = toolsAnswering(populatedCms)
      const local = await called(tools, name, args)

      expect(local.isError ?? false, name).toBe(false)
      expect(local.structuredContent, name).toBeDefined()

      const wire = await wireCall(name, args)

      expect(wire.result.isError ?? false, JSON.stringify(wire.result.content)).toBe(false)
      expect(wire.result.structuredContent).toEqual(
        JSON.parse(wire.result.content[0]?.text ?? 'null'),
      )
    },
  )
  it('answers portfolio_summary for a member with no settings and no holdings', async () => {
    const { result } = await wireCall('portfolio_summary', {}, () => page([]))

    expect(result.isError ?? false, JSON.stringify(result.content)).toBe(false)
    expect(result.structuredContent).toMatchObject({ netWorth: 0, openHoldings: 0 })
  })
})
