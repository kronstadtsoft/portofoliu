import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Answer, type Call, page, type Reply } from './fakes/cms'
import { called, jsonOf, toolsAnswering } from './fakes/server'

const NOW = '2026-08-07T12:46:51.000Z'

const YESTERDAY_CLOSE = '2026-08-06T21:40:07.000Z'

const TODAYS_LAST_RUN = '2026-08-07T12:45:00.000Z'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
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

const cash = (id: number, amount: number) => ({
  id,
  name: `Cash ${id}`,
  account: 3,
  kind: 'cash',
  valuation: 'manual',
  quantity: 1,
  manualValue: { amount, currency: 'EUR', asOf: NOW },
  closedAt: null,
})

const todaysRow = {
  id: 20,
  date: '2026-08-07T00:00:00.000Z',
  baseCurrency: 'EUR',
  totalValue: 89_779.3,
  unvaluedCount: 0,
  createdAt: '2026-08-07T00:04:11.000Z',
  updatedAt: TODAYS_LAST_RUN,
}

const yesterdaysRow = {
  id: 19,
  date: '2026-08-06T00:00:00.000Z',
  baseCurrency: 'EUR',
  totalValue: 143_373.73,
  unvaluedCount: 0,
  createdAt: '2026-08-06T00:03:58.000Z',
  updatedAt: YESTERDAY_CLOSE,
}

const ledger =
  (holdings: readonly unknown[], snapshots: readonly unknown[]): Answer =>
  (call: Call): Reply => {
    if (call.path === '/api/user-settings/mine') {
      return { body: settings }
    }

    if (call.path === '/api/holdings') {
      return page(holdings)
    }

    if (call.path === '/api/snapshots') {
      return page(snapshots)
    }

    return page([])
  }

type Summary = Record<string, unknown>

const summaryOf = async (answer: Answer): Promise<Summary> => {
  const { tools } = toolsAnswering(answer)

  return jsonOf(await called(tools, 'portfolio_summary')) as Summary
}

describe('portfolio_summary movement', () => {
  it('compares against the previous day, never against the row this day keeps rewriting', async () => {
    const summary = await summaryOf(ledger([cash(1, 87_069.72)], [todaysRow, yesterdaysRow]))

    expect(summary['movement']).toEqual({
      since: YESTERDAY_CLOSE,
      previousValue: 143_373.73,
      change: -56_304.01,
      changePct: -39.27,
    })
    expect(summary['movementNote']).toBeNull()
  })

  it('leaves the baseline untouched when today rewrites its own row over and over', async () => {
    const before = await summaryOf(ledger([cash(1, 87_069.72)], [todaysRow, yesterdaysRow]))
    const rewritten = {
      ...todaysRow,
      totalValue: 87_069.72,
      updatedAt: '2026-08-07T12:46:00.000Z',
    }
    const after = await summaryOf(ledger([cash(1, 87_069.72)], [rewritten, yesterdaysRow]))

    expect(after['movement']).toEqual(before['movement'])
  })

  it('moves netWorth but not previousValue when a holding is added at midday', async () => {
    const snapshots = [todaysRow, yesterdaysRow]
    const before = await summaryOf(ledger([cash(1, 87_069.72)], snapshots))
    const after = await summaryOf(ledger([cash(1, 87_069.72), cash(2, 1000)], snapshots))
    const first = before['movement'] as Record<string, unknown>
    const second = after['movement'] as Record<string, unknown>

    expect(before['netWorth']).toBe(87_069.72)
    expect(after['netWorth']).toBe(88_069.72)
    expect(second['previousValue']).toBe(first['previousValue'])
    expect(second['since']).toBe(first['since'])
    expect(second['change']).toBe(-55_304.01)
  })

  it('folds a midday holding into the baseline only once that day has become an earlier day', async () => {
    vi.setSystemTime('2026-08-08T09:00:00.000Z')

    const summary = await summaryOf(
      ledger([cash(1, 87_069.72), cash(2, 1000)], [todaysRow, yesterdaysRow]),
    )

    expect(summary['movement']).toEqual({
      since: TODAYS_LAST_RUN,
      previousValue: 89_779.3,
      change: -1709.58,
      changePct: -1.9,
    })
  })

  it('omits the move on the first day, with a note rather than a number', async () => {
    const summary = await summaryOf(ledger([cash(1, 87_069.72)], [todaysRow]))

    expect(summary['movement']).toBeNull()
    expect(summary['movementNote']).toBe(
      'no stored valuation from an earlier day to compare against yet',
    )
  })

  it('reaches back over a gap in the series and dates the move by the row it found', async () => {
    const stale = {
      ...yesterdaysRow,
      date: '2026-08-02T00:00:00.000Z',
      updatedAt: '2026-08-02T20:11:00.000Z',
    }
    const summary = await summaryOf(ledger([cash(1, 87_069.72)], [todaysRow, stale]))
    const movement = summary['movement'] as Record<string, unknown>

    expect(movement['since']).toBe('2026-08-02T20:11:00.000Z')
    expect(movement['previousValue']).toBe(143_373.73)
  })

  it('will not measure across a base-currency change, and says so rather than claiming a new account', async () => {
    const foreign = { ...yesterdaysRow, baseCurrency: 'USD' }
    const older = {
      ...yesterdaysRow,
      id: 18,
      date: '2026-08-05T00:00:00.000Z',
      baseCurrency: 'USD',
    }
    const summary = await summaryOf(ledger([cash(1, 87_069.72)], [todaysRow, foreign, older]))

    expect(summary['movement']).toBeNull()
    expect(summary['movementNote']).toBe(
      'the stored valuations from earlier days were recorded in a different base currency, so there is nothing comparable to measure against yet',
    )
  })

  it('still reports a first day as a first day when the only foreign row is today', async () => {
    const foreignToday = { ...todaysRow, baseCurrency: 'USD' }
    const summary = await summaryOf(ledger([cash(1, 87_069.72)], [foreignToday]))

    expect(summary['movement']).toBeNull()
    expect(summary['movementNote']).toBe(
      'no stored valuation from an earlier day to compare against yet',
    )
  })

  it('refuses to date a move from a row that carries no write time', async () => {
    const undated = { ...yesterdaysRow, createdAt: undefined, updatedAt: undefined }
    const summary = await summaryOf(ledger([cash(1, 87_069.72)], [todaysRow, undated]))

    expect(summary['movement']).toBeNull()
    expect(summary['movementNote']).toBe(
      'the stored valuation from the earlier day carries no write time, so the move cannot be honestly dated',
    )
  })
})
