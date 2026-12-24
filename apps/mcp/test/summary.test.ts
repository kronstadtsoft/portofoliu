import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Answer, type Call, fakeCms, page, paginated, type Reply } from './fakes/cms'
import { called, grantedServer, jsonOf, KEY, toolsAnswering } from './fakes/server'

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

const mortgageRow = {
  id: 3,
  name: 'Mortgage',
  account: null,
  kind: 'liability',
  valuation: 'manual',
  quantity: 1,
  manualValue: { amount: 60_000, currency: 'EUR', asOf: NOW },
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

describe('portfolio_summary', () => {
  it('totals every position in the base currency and says what could not be valued', async () => {
    const { tools } = toolsAnswering(portfolioAnswer)
    const summary = jsonOf(await called(tools, 'portfolio_summary')) as Record<string, unknown>

    expect(summary['baseCurrency']).toBe('EUR')
    expect(summary['grossAssets']).toBe(9000)
    expect(summary['totalLiabilities']).toBe(0)
    expect(summary['netWorth']).toBe(9000)
    expect(summary['valuedCount']).toBe(2)
    expect(summary['unvaluedCount']).toBe(0)
    expect(summary['byKind']).toEqual([
      { kind: 'stock', value: 8000, sharePct: 88.89 },
      { kind: 'cash', value: 1000, sharePct: 11.11 },
    ])
  })

  it('subtracts what is owed, and leaves it out of every asset share', async () => {
    const { tools } = toolsAnswering((call) =>
      call.path === '/api/holdings'
        ? page([holdingRow, cashRow, mortgageRow])
        : portfolioAnswer(call),
    )
    const summary = jsonOf(await called(tools, 'portfolio_summary')) as Record<string, unknown>

    expect(summary['grossAssets']).toBe(9000)
    expect(summary['totalLiabilities']).toBe(60_000)
    expect(summary['netWorth']).toBe(-51_000)
    expect(summary['byKind']).toEqual([
      { kind: 'stock', value: 8000, sharePct: 88.89 },
      { kind: 'cash', value: 1000, sharePct: 11.11 },
      { kind: 'liability', value: 60_000, sharePct: null },
    ])
  })

  it('says how far each category is from the target the member set', async () => {
    const { tools } = toolsAnswering((call) =>
      call.path === '/api/user-settings/mine'
        ? { body: { ...settings, allocationTargets: { equities: 80, bonds: 20 } } }
        : portfolioAnswer(call),
    )
    const summary = jsonOf(await called(tools, 'portfolio_summary')) as Record<string, unknown>

    expect(summary['targets']).toEqual([
      {
        category: 'equities',
        targetPct: 80,
        sharePct: 88.89,
        overByPct: 8.89,
        overByAmount: 800,
      },
      { category: 'bonds', targetPct: 20, sharePct: 0, overByPct: -20, overByAmount: -1800 },
      { category: 'cash', targetPct: 0, sharePct: 11.11, overByPct: 11.11, overByAmount: 1000 },
    ])
  })

  it('takes no row-cap parameter, because the summary is always over the whole ledger', () => {
    const server = grantedServer(fakeCms(() => page([])).fetcher, {
      key: KEY,
      keyId: 1,
      scope: 'read',
    })
    const schema = server.toolInputSchemaJson('portfolio_summary') as {
      properties?: Record<string, unknown>
    }

    expect(schema.properties).toEqual({})
  })

  it('returns exactly the summary fields, with no truncation marker', async () => {
    const { tools } = toolsAnswering(portfolioAnswer)
    const summary = jsonOf(await called(tools, 'portfolio_summary')) as Record<string, unknown>

    expect(Object.keys(summary).sort()).toEqual(
      [
        'baseCurrency',
        'asOf',
        'grossAssets',
        'totalLiabilities',
        'netWorth',
        'byKind',
        'targets',
        'openHoldings',
        'valuedCount',
        'unvaluedCount',
        'staleCount',
        'issues',
        'movement',
        'movementNote',
      ].sort(),
    )
    expect(summary['movement']).toEqual({
      since: '2026-08-06T21:40:07.000Z',
      previousValue: 8000,
      change: 1000,
      changePct: 12.5,
    })
  })

  it('is computed over every open holding, past any single page of rows', async () => {
    const rows = Array.from({ length: 1250 }, (_, index) => ({
      id: index + 1,
      name: `Holding ${index + 1}`,
      account: 3,
      kind: 'cash',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 100, currency: 'EUR', asOf: NOW },
      closedAt: null,
    }))
    const { tools } = toolsAnswering((call) =>
      call.path === '/api/holdings' ? paginated(rows, call) : portfolioAnswer(call),
    )
    const summary = jsonOf(await called(tools, 'portfolio_summary')) as Record<string, unknown>

    expect(summary['openHoldings']).toBe(1250)
    expect(summary['netWorth']).toBe(125_000)
    expect(summary['valuedCount']).toBe(1250)
  })
})
