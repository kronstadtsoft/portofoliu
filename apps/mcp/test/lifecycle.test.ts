import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { serverWithGrant } from '../src/server'
import { type Answer, type Call, fakeCms, page, type Reply, written } from './fakes/cms'
import { called, jsonOf, KEY, toolsAnswering } from './fakes/server'

const NOW = '2026-08-12T09:00:00.000Z'

const DELISTED_ON = '2025-05-13T00:00:00.000Z'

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

const xlm = (over: Record<string, unknown> = {}) => ({
  id: 12,
  name: 'Xtract One',
  account: 3,
  kind: 'stock',
  valuation: 'price-feed',
  lifecycle: 'delisted',
  lifecycleChangedAt: NOW,
  symbol: 'XLM.L',
  quantity: 29_743,
  unitMultiplier: 1,
  closedAt: null,
  ...over,
})

const live = {
  id: 13,
  name: 'ASML',
  account: 3,
  kind: 'stock',
  valuation: 'price-feed',
  lifecycle: 'active',
  symbol: 'ASML.AS',
  quantity: 10,
  unitMultiplier: 1,
  closedAt: null,
}

const prices = [
  {
    id: 9,
    symbol: 'XLM.L',
    price: 0.0769,
    currency: 'EUR',
    source: 'yahoo',
    fetchedAt: DELISTED_ON,
    checkedAt: DELISTED_ON,
  },
  {
    id: 10,
    symbol: 'ASML.AS',
    price: 800,
    currency: 'EUR',
    source: 'yahoo',
    fetchedAt: NOW,
    checkedAt: NOW,
  },
]

const ledger =
  (holdings: readonly Record<string, unknown>[]): Answer =>
  (call: Call): Reply => {
    if (call.path === '/api/user-settings/mine') {
      return { body: settings }
    }

    if (call.path === '/api/holdings') {
      return page([...holdings])
    }

    if (call.path === MARKET_LATEST_PATH) {
      return { body: { prices, fxRates: [] } }
    }

    return page([])
  }

const descriptionOf = (name: string) =>
  toolsAnswering(() => page([])).tools.get(name)?.description ?? ''

const lifecycleArg = (): { description?: string; enum?: string[] } => {
  const server = serverWithGrant(fakeCms(() => page([])).fetcher, {
    key: KEY,
    keyId: 1,
    scope: 'read-write',
  })
  const schema = server.toolInputSchemaJson('upsert_holding') as {
    properties: { lifecycle: { description?: string; enum?: string[] } }
  }

  return schema.properties.lifecycle
}

describe('upsert_holding takes a lifecycle', () => {
  it('offers exactly the three states', () => {
    expect(lifecycleArg().enum).toEqual(['active', 'suspended', 'delisted'])
  })

  it('tells the caller not to infer it from how a fetch behaved', () => {
    const described = lifecycleArg().description ?? ''

    expect(described).toContain('never from how a fetch behaved')
    expect(described).toContain('A source being down is not a delisting')
    expect(described).toContain('Delisted stops the stored quote counting toward net worth')
  })

  it('sends it straight through as the field the CMS names', async () => {
    const { cms, tools } = toolsAnswering(() => written(xlm()))

    await called(tools, 'upsert_holding', { id: 12, lifecycle: 'delisted' })

    expect(cms.calls[0]?.method).toBe('PATCH')
    expect(cms.calls[0]?.path).toBe('/api/holdings/12')
    expect(cms.calls[0]?.body).toEqual({ lifecycle: 'delisted' })
  })

  it('carries the XLM.L-shaped example in its own description', () => {
    const described = descriptionOf('upsert_holding')

    expect(described).toContain('delisted-unvalued')
    expect(described).toContain('"lifecycle": "delisted"')
    expect(described).toContain('"amount": 0')
  })
})

describe('list_holdings exposes the lifecycle', () => {
  it('puts lifecycle and lifecycleChangedAt on the row', async () => {
    const { tools } = toolsAnswering(ledger([xlm()]))
    const answer = jsonOf(await called(tools, 'list_holdings', {})) as {
      rows: Record<string, unknown>[]
    }

    expect(answer.rows[0]).toMatchObject({
      lifecycle: 'delisted',
      lifecycleChangedAt: NOW,
    })
  })

  it('reports a delisted row unvalued, under delisted-unvalued, with its last quote shown', async () => {
    const { tools } = toolsAnswering(ledger([xlm()]))
    const answer = jsonOf(await called(tools, 'list_holdings', {})) as {
      rows: Record<string, unknown>[]
    }

    expect(answer.rows[0]?.['value']).toBeUndefined()
    expect(answer.rows[0]).toMatchObject({
      unitPrice: 0.0769,
      pricedAt: DELISTED_ON,
      issues: ['delisted-unvalued'],
    })
  })

  it('keeps valuing a suspended row and flags it alongside', async () => {
    const { tools } = toolsAnswering(ledger([xlm({ lifecycle: 'suspended', quantity: 100 })]))
    const answer = jsonOf(await called(tools, 'list_holdings', {})) as {
      rows: Record<string, unknown>[]
    }

    expect(answer.rows[0]?.['value']).toBe(7.69)
    expect(answer.rows[0]?.['issues']).toContain('suspended')
  })

  it('says in its description what the two new codes mean', () => {
    const described = descriptionOf('list_holdings')

    expect(described).toContain('`lifecycle`')
    expect(described).toContain('delisted-unvalued')
    expect(described).toContain('`suspended`')
  })
})

describe('portfolio_summary keeps delisted apart from stale', () => {
  it('counts it as unvaluable without counting it as stale', async () => {
    const { tools } = toolsAnswering(ledger([xlm(), live]))
    const answer = jsonOf(await called(tools, 'portfolio_summary', {})) as {
      netWorth: number
      valuedCount: number
      unvaluedCount: number
      staleCount: number
      issues: string[]
    }

    expect(answer.netWorth).toBe(8000)
    expect(answer.valuedCount).toBe(1)
    expect(answer.unvaluedCount).toBe(1)
    expect(answer.staleCount).toBe(0)
    expect(answer.issues).toEqual(['delisted-unvalued'])
  })

  it('says in its description that delisted is not stale', () => {
    const described = descriptionOf('portfolio_summary')

    expect(described).toContain('delisted-unvalued')
    expect(described).toContain('never as stale')
  })
})
