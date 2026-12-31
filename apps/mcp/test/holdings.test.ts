import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Answer, type Call, page, type Reply } from './fakes/cms'
import { called, jsonOf, toolsAnswering } from './fakes/server'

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

const holding = (id: number, account: number, closedAt: string | null) => ({
  id,
  name: `Holding ${id}`,
  account,
  kind: 'cash',
  valuation: 'manual',
  quantity: 1,
  manualValue: { amount: 100, currency: 'EUR', asOf: NOW },
  closedAt,
})

const row =
  (rows: Record<string, unknown>[]): Answer =>
  (call: Call): Reply => {
    if (call.path === '/api/user-settings/mine') {
      return { body: settings }
    }

    if (call.path === '/api/holdings') {
      const openOnly = call.search.get('where[closedAt][exists]') === 'false'
      const accountId = call.search.get('where[account][equals]')
      const filtered = rows.filter(
        (entry) =>
          (!openOnly || entry['closedAt'] === null) &&
          (accountId === null || String(entry['account']) === accountId),
      )
      const requested = Number(call.search.get('limit') ?? filtered.length)
      const shown = filtered.slice(0, requested)

      return page(shown, filtered.length)
    }

    return page([])
  }

describe('list_holdings filtering', () => {
  it('reports total as the size of the filtered set, not the whole ledger', async () => {
    const rows = [
      holding(1, 3, null),
      holding(2, 7, null),
      holding(3, 3, '2026-01-01T00:00:00.000Z'),
    ]
    const { tools } = toolsAnswering(row(rows))
    const answer = jsonOf(await called(tools, 'list_holdings', { accountId: 7 })) as {
      rows: { id: number }[]
      total: number
      truncated: boolean
    }

    expect(answer.rows.map((entry) => entry.id)).toEqual([2])
    expect(answer.total).toBe(1)
    expect(answer.truncated).toBe(false)
    expect('note' in answer).toBe(false)
  })

  it('keeps the open-only page tight when closed positions are excluded', async () => {
    const rows = [holding(1, 3, null), holding(5, 3, '2026-01-01T00:00:00.000Z')]
    const { tools } = toolsAnswering(row(rows))
    const answer = jsonOf(await called(tools, 'list_holdings')) as {
      rows: { id: number }[]
      total: number
      truncated: boolean
    }

    expect(answer.rows.map((entry) => entry.id)).toEqual([1])
    expect(answer.total).toBe(1)
    expect(answer.truncated).toBe(false)
  })
})

describe('list_holdings beyond one page', () => {
  it('hands back a cursor for the rest instead of asking for a higher limit', async () => {
    const rows = Array.from({ length: 5 }, (_, index) => holding(index + 1, 3, null))
    const { tools } = toolsAnswering(row(rows))
    const answer = jsonOf(await called(tools, 'list_holdings', { limit: 1 })) as {
      truncated: boolean
      nextCursor: string
      note: string
    }

    expect(answer.truncated).toBe(true)
    expect(answer.nextCursor).toEqual(expect.any(String))
    expect(answer.note).toContain('nextCursor')
    expect(answer.note).not.toContain('higher limit')
  })

  it('holds a page to a size an assistant can read', () => {
    const { tools } = toolsAnswering(row([]))

    expect(() => tools.get('list_holdings')?.call({ limit: 101 })).toThrow()
  })
})

describe('list_accounts filtering', () => {
  it('reports total as the non-archived set, matching the rows returned', async () => {
    const accounts = [
      {
        id: 1,
        name: 'Broker',
        type: 'broker',
        institution: null,
        currency: 'EUR',
        archived: false,
        notes: null,
      },
      {
        id: 2,
        name: 'Old bank',
        type: 'bank',
        institution: null,
        currency: 'EUR',
        archived: true,
        notes: null,
      },
    ]
    const { tools } = toolsAnswering((call) => {
      if (call.path !== '/api/accounts') {
        return page([])
      }
      const openOnly = call.search.get('where[archived][equals]') === 'false'
      const shown = accounts.filter((entry) => !openOnly || entry['archived'] === false)

      return page(shown)
    })
    const answer = jsonOf(await called(tools, 'list_accounts')) as {
      rows: { id: number }[]
      total: number
      truncated: boolean
    }

    expect(answer.rows.map((entry) => entry.id)).toEqual([1])
    expect(answer.total).toBe(1)
    expect(answer.truncated).toBe(false)
  })
})

describe('portfolio_exposure', () => {
  it('says what the funds are in, and what nobody described', async () => {
    const fund = { ...holding(1, 3, null), kind: 'etf', symbol: 'WRLD' }
    const { tools } = toolsAnswering(
      row([
        fund,
        { ...fund, id: 2, closedAt: NOW, sectors: { energy: 40 }, countries: { US: 100 } },
        { ...holding(3, 3, null), kind: 'stock' },
        holding(4, 3, null),
      ]),
    )

    expect(jsonOf(await called(tools, 'portfolio_exposure', {}))).toEqual({
      baseCurrency: 'EUR',
      total: 200,
      sectors: {
        parts: [{ key: 'energy', name: 'Energy', value: 40, sharePct: 20 }],
        unknown: { value: 160, sharePct: 80 },
      },
      countries: {
        parts: [{ key: 'US', name: 'United States', value: 100, sharePct: 50 }],
        unknown: { value: 100, sharePct: 50 },
      },
      notDescribed: [
        { holdingId: 3, name: 'Holding 3', value: 100, lacks: ['sectors', 'countries'] },
      ],
      holdingsNotDescribed: 1,
      holdingsWithoutValue: 0,
      companies: [
        { name: 'Holding 3', value: 100, sharePct: 50, ownedDirectly: 100, holdingIds: [3] },
      ],
      companiesCounted: 1,
      fundOverlaps: [],
      fundsWithoutCompanies: [{ holdingId: 1, name: 'Holding 1' }],
    })
  })

  it('adds up a company across a fund and a share, and compares two funds', async () => {
    const fund = { ...holding(1, 3, null), kind: 'etf', symbol: 'WRLD' }
    const chips = { name: 'CHIPS INC', weight: 10 }
    const { tools } = toolsAnswering(
      row([
        { ...fund, contents: [chips, { name: 'Oil', weight: 5 }] },
        {
          ...fund,
          id: 2,
          symbol: 'TECH',
          contents: [{ ...chips, name: 'Chips Corp.', weight: 30 }],
        },
        { ...holding(3, 3, null), kind: 'stock', name: 'Chips' },
      ]),
    )

    expect(jsonOf(await called(tools, 'portfolio_exposure', {}))).toMatchObject({
      companies: [
        { name: 'Chips', value: 140, ownedDirectly: 100, holdingIds: [1, 2, 3] },
        { name: 'Oil', value: 5, ownedDirectly: 0, holdingIds: [1] },
      ],
      fundOverlaps: [{ holdingIds: [1, 2], sharePct: 10, companiesInBoth: 1 }],
      fundsWithoutCompanies: [],
    })
  })
})
