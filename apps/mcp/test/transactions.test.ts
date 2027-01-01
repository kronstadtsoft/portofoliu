import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Answer, page, written } from './fakes/cms'
import { called, jsonOf, textOf, toolsAnswering } from './fakes/server'

const NOW = '2026-12-24T09:00:00.000Z'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

const FUND = {
  id: 4,
  name: 'World fund',
  kind: 'etf',
  valuation: 'manual',
  quantity: 5,
  manualValue: { amount: 600, currency: 'EUR', asOf: '2026-12-20T10:00:00.000Z' },
  closedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.200Z',
}

const BOUGHT = {
  id: 9,
  holding: 4,
  type: 'buy',
  date: '2026-06-01T00:00:00.000Z',
  quantity: 5,
  amount: 500,
  currency: 'EUR',
  changesHolding: true,
  createdAt: '2026-12-10T09:00:00.100Z',
}

const PAID = { ...BOUGHT, id: 10, type: 'dividend', quantity: null, amount: 20 }

const ledger =
  (holding: Record<string, unknown> | null, entries: readonly Record<string, unknown>[]): Answer =>
  ({ method, path, search }) => {
    if (method !== 'GET') {
      return written(BOUGHT)
    }
    if (path === '/api/transactions') {
      return page([...entries])
    }
    if (path === '/api/market-history') {
      return page([{ series: 'world', days: { '2026-05-29': 100, '2026-12-23': 110 } }])
    }
    if (path === '/api/holdings') {
      const openOnly = search.get('where[closedAt][exists]') === 'false'
      return page(holding === null || (openOnly && holding['closedAt'] !== null) ? [] : [holding])
    }
    if (path === '/api/holdings/4') {
      return { body: holding }
    }
    return {
      body: path === MARKET_LATEST_PATH ? { prices: [], fxRates: [] } : { baseCurrency: 'EUR' },
    }
  }

const ask = async (
  tool: string,
  args: Record<string, unknown>,
  holding: Record<string, unknown> | null = FUND,
  entries: readonly Record<string, unknown>[] = [BOUGHT, PAID],
) => {
  const { cms, tools } = toolsAnswering(ledger(holding, entries))
  const result = await called(tools, tool, args)
  return { result, writes: cms.calls.filter(({ method }) => method !== 'GET'), calls: cms.calls }
}

describe('list_transactions', () => {
  it('lists what was recorded, narrowed by the CMS', async () => {
    const { result, calls } = await ask('list_transactions', { holdingId: 4, to: '2026-12-31' })
    expect(jsonOf(result)).toMatchObject({
      total: 2,
      rows: [
        { id: 9, holdingId: 4, type: 'buy', date: '2026-06-01', amount: 500 },
        { id: 10, type: 'dividend' },
      ],
    })
    expect(Object.fromEntries(calls[0]?.search ?? [])).toMatchObject({
      'where[holding][equals]': '4',
      'where[date][less_than_equal]': '2026-12-31T00:00:00.000Z',
      sort: '-date,-id',
    })
  })
})

describe('holding_return', () => {
  it('states what a holding earned, dividends included', async () => {
    const { result } = await ask('holding_return', { holdingId: 4 })
    expect(jsonOf(result)).toMatchObject({
      name: 'World fund',
      transactions: 2,
      return: {
        currency: 'EUR',
        invested: 500,
        unrealised: 100,
        income: 20,
        total: 120,
        ratePct: 24,
        rateBasis: 'total-since-first-transaction',
      },
      // The dividend leaves the index on the day it was paid, which here is the first one.
      sameMoneyInIndex: [{ name: 'MSCI World', total: 48, ratePct: 9.6 }],
    })
  })

  it.each([
    ['trades that do not explain the quantity', { quantity: 7 }, 'do not add up'],
    [
      'a value older than the last trade',
      { manualValue: { ...FUND.manualValue, asOf: '2026-12-01T00:00:00.000Z' } },
      'before its last trade',
    ],
  ])('gives the reason and no figure for %s', async (_, change, reason) => {
    const { result } = await ask('holding_return', { holdingId: 4 }, { ...FUND, ...change })
    expect(jsonOf(result)).toMatchObject({ return: null, note: expect.stringContaining(reason) })
  })

  it('refuses a debt and a holding that is not there', async () => {
    const debt = await ask('holding_return', { holdingId: 4 }, { ...FUND, kind: 'liability' })
    expect(textOf(debt.result)).toContain('is a debt')
    const none = await ask('holding_return', { holdingId: 4 }, null)
    expect(textOf(none.result)).toContain('no holding 4')
  })
})

describe('portfolio_return', () => {
  it('adds up the holdings and says what each one added', async () => {
    const { result } = await ask('portfolio_return', {})
    expect(jsonOf(result)).toMatchObject({
      currency: 'EUR',
      return: {
        invested: 500,
        income: 20,
        value: 600,
        total: 120,
        ratePct: 24,
        rateBasis: 'total-since-first-transaction',
      },
      holdings: [{ holdingId: 4, name: 'World fund', total: 120, ratePct: 24 }],
      holdingsCounted: 1,
      holdingsNotCounted: 0,
      sameMoneyInIndex: [{ name: 'MSCI World', total: 48, ratePct: 9.6 }],
    })
  })

  it('says how the investments did over time, for those with daily prices', async () => {
    const share = { ...FUND, valuation: 'price-feed', symbol: 'KO', manualValue: null }
    const price = {
      symbol: 'KO',
      price: 121,
      currency: 'EUR',
      fetchedAt: NOW,
      checkedAt: NOW,
    }
    const days = { '2026-06-01': 100, '2026-11-23': 110, '2026-12-23': 120 }
    const answer = ledger(share, [BOUGHT])
    const { tools } = toolsAnswering((call) => {
      if (call.path === MARKET_LATEST_PATH) {
        return { body: { prices: [price], fxRates: [] } }
      }
      return call.path === '/api/price-history'
        ? page([{ symbol: 'KO', currency: 'EUR', days }])
        : answer(call)
    })

    const read = jsonOf(await called(tools, 'portfolio_return', {}))
    expect(read).toMatchObject({
      timeWeighted: {
        holdingsCounted: 1,
        withoutDailyPrices: [],
        periods: [
          { period: '1m', since: '2026-11-24', totalPct: 10, perYearPct: null },
          { period: '3m', totalPct: 21 },
          { period: 'all', since: '2026-05-31', totalPct: 21 },
        ],
      },
    })
  })

  const accountsOf =
    (holdings: readonly Record<string, unknown>[], accounts: readonly unknown[]): Answer =>
    (call) =>
      call.path === '/api/accounts'
        ? page(accounts)
        : call.path === '/api/holdings'
          ? page(holdings)
          : ledger(FUND, [BOUGHT, { ...BOUGHT, id: 12, holding: 5, amount: 300 }])(call)

  it('narrows to one account, or to what is in none', async () => {
    const two = [
      { ...FUND, account: 3 },
      { ...FUND, id: 5, name: 'Bond fund', account: null },
    ]
    const { tools } = toolsAnswering(accountsOf(two, [{ id: 3, name: 'Broker' }]))
    const read = async (args: Record<string, unknown>) =>
      jsonOf(await called(tools, 'portfolio_return', args))

    expect(await read({})).toMatchObject({ holdingsCounted: 2, return: { invested: 800 } })
    expect(await read({ accountId: 3 })).toMatchObject({
      account: { accountId: 3, name: 'Broker' },
      holdings: [{ holdingId: 4 }],
      holdingsCounted: 1,
      return: { invested: 500, total: 100 },
    })
    expect(await read({ accountId: 'direct' })).toMatchObject({
      account: { accountId: null },
      holdings: [{ holdingId: 5 }],
      return: { invested: 300, total: 300 },
    })
  })

  it('refuses an account that is not there', async () => {
    const { tools } = toolsAnswering(accountsOf([FUND], []))
    const result = await called(tools, 'portfolio_return', { accountId: 8 })
    expect(textOf(result)).toContain('no account 8')
  })

  it('counts a holding that was sold', async () => {
    const sold = { ...FUND, closedAt: '2026-10-01T00:00:00.000Z' }
    const sale = { ...BOUGHT, id: 11, type: 'sell', date: '2026-10-01T00:00:00.000Z', amount: 650 }
    const { result } = await ask('portfolio_return', {}, sold, [BOUGHT, sale])
    expect(jsonOf(result)).toMatchObject({ return: { value: 0, total: 150 }, holdingsCounted: 1 })
  })

  it('names the holdings it could not count and explains why', async () => {
    const { result } = await ask('portfolio_return', {}, { ...FUND, quantity: 7 })
    expect(jsonOf(result)).toMatchObject({
      return: null,
      holdingsNotCounted: 1,
      notCounted: [{ holdingId: 4, name: 'World fund', reason: 'quantity' }],
      reasons: { quantity: expect.stringContaining('do not add up') },
    })
  })
})

describe('dividends_to_record', () => {
  it('states an estimate for the units held, and is quiet once it is recorded', async () => {
    const share = { ...FUND, valuation: 'price-feed', symbol: 'KO', manualValue: null }
    const price = {
      symbol: 'KO',
      price: 70,
      currency: 'USD',
      fetchedAt: NOW,
      checkedAt: NOW,
      dividendDay: '2026-12-01T00:00:00.000Z',
      dividendAmount: 0.51,
    }
    const read = async (entries: readonly Record<string, unknown>[]) => {
      const answer = ledger(share, entries)
      const { tools } = toolsAnswering((call) =>
        call.path === MARKET_LATEST_PATH
          ? { body: { prices: [price], fxRates: [] } }
          : answer(call),
      )
      return jsonOf(await called(tools, 'dividends_to_record', {}))
    }

    expect(await read([BOUGHT, PAID])).toEqual({
      dividends: [
        {
          holdingId: 4,
          name: 'World fund',
          exDividendDay: '2026-12-01',
          units: 5,
          perUnit: 0.51,
          amountBeforeTax: 2.55,
          currency: 'USD',
        },
      ],
      total: 1,
    })
    expect(await read([BOUGHT, { ...PAID, date: '2026-12-20T00:00:00.000Z' }])).toMatchObject({
      total: 0,
    })
  })
})

describe('record_transaction', () => {
  const buy = {
    holdingId: 4,
    type: 'buy',
    date: '2026-06-01',
    quantity: 5,
    amount: 500,
    currency: 'EUR',
  }

  it('records a trade that changes its holding', async () => {
    const { result, writes } = await ask('record_transaction', { ...buy, changesHolding: true })
    expect(jsonOf(result)).toMatchObject({ operation: 'created', doc: { id: 9, holdingId: 4 } })
    expect(writes).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: '/api/transactions',
        body: {
          holding: 4,
          type: 'buy',
          date: '2026-06-01T00:00:00.000Z',
          quantity: 5,
          amount: 500,
          currency: 'EUR',
          changesHolding: true,
        },
      }),
    ])
  })

  it('will not guess whether the holding already counts a trade', async () => {
    const { result, writes } = await ask('record_transaction', buy)
    expect(textOf(result)).toContain('Nothing was saved. changesHolding')
    expect(writes).toEqual([])
  })

  it('keeps the tax withheld from income, and refuses it on a trade', async () => {
    const { quantity: _, ...paid } = { ...buy, type: 'dividend', amount: 85, taxWithheld: 15 }
    const { writes } = await ask('record_transaction', paid)
    expect(writes).toEqual([
      expect.objectContaining({ body: expect.objectContaining({ amount: 85, taxWithheld: 15 }) }),
    ])

    const traded = { ...buy, changesHolding: false, taxWithheld: 15 }
    const refused = await ask('record_transaction', traded)
    expect(textOf(refused.result)).toContain('Nothing was saved. taxWithheld')
    expect(refused.writes).toEqual([])

    const corrected = await ask('record_transaction', { id: 9, taxWithheld: 15 })
    expect(jsonOf(corrected.result)).toMatchObject({
      warnings: [expect.stringContaining('taxWithheld was not saved')],
    })
  })

  it('refuses a correction that would move the transaction', async () => {
    const { result, writes } = await ask('record_transaction', { id: 9, holdingId: 5 })
    expect(textOf(result)).toContain('cannot move a transaction')
    expect(writes).toEqual([])
  })

  it('finds an earlier attempt, and warns when the holding never took it', async () => {
    const again = { ...buy, changesHolding: true, requestId: 'trade-0001' }
    const { result, writes } = await ask('record_transaction', again)
    expect(jsonOf(result)).toMatchObject({ operation: 'already-created' })
    expect(jsonOf(result)).not.toHaveProperty('warnings')
    expect(writes).toEqual([])

    const before = { ...FUND, updatedAt: '2026-12-01T00:00:00.000Z' }
    const missed = await ask('record_transaction', again, before)
    expect(jsonOf(missed.result)).toMatchObject({
      warnings: [expect.stringContaining('its holding has not changed since')],
    })
  })
})

describe('expected_income', () => {
  it('estimates a year from past dividends, and names what it cannot tell', async () => {
    const share = {
      ...FUND,
      valuation: 'price-feed',
      symbol: 'KO',
      manualValue: null,
      costBasis: { amount: 300, currency: 'EUR' },
    }
    const price = { symbol: 'KO', price: 100, currency: 'EUR', fetchedAt: NOW, checkedAt: NOW }
    const read = async (rows: readonly Record<string, unknown>[]) => {
      const answer = ledger(share, [])
      const { tools } = toolsAnswering((call) => {
        if (call.path === MARKET_LATEST_PATH) {
          return { body: { prices: [price], fxRates: [] } }
        }
        return call.path === '/api/price-history' ? page([...rows]) : answer(call)
      })
      return jsonOf(await called(tools, 'expected_income', {}))
    }

    expect(
      await read([
        {
          symbol: 'KO',
          currency: 'EUR',
          updatedAt: NOW,
          payouts: { '2026-06-11': 1, '2026-12-10': 1 },
        },
      ]),
    ).toMatchObject({
      currency: 'EUR',
      total: 10,
      yieldPct: 2,
      yieldOnCostPct: 3.33,
      holdings: [{ holdingId: 4, basis: 'dividends', payments: 2, perUnit: 2, amount: 10 }],
      dividends: [
        { holdingId: 4, day: '2027-06-11', amount: 5 },
        { holdingId: 4, day: '2027-12-10', amount: 5 },
      ],
      dividendsCounted: 2,
      holdingsCounted: 1,
      holdingsUnknown: 0,
    })
    expect(await read([])).toMatchObject({
      total: 0,
      holdings: [],
      unknown: [{ holdingId: 4, name: 'World fund' }],
      holdingsUnknown: 1,
    })
  })
})
