import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Call, page } from './fakes/cms'
import { called, jsonOf, toolsAnswering } from './fakes/server'

const NOW = '2026-08-07T12:00:00.000Z'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

const house = (amount: number) => ({
  id: 1,
  name: 'House',
  kind: 'real-estate',
  valuation: 'manual',
  quantity: 1,
  manualValue: { amount, currency: 'EUR', asOf: NOW },
  closedAt: null,
})

const share = (holdingId: number, name: string, price: number) => ({
  holdingId,
  name,
  kind: 'stock',
  valuation: 'price-feed',
  quantity: 10,
  unitMultiplier: 1,
  value: 10 * price,
})

const storedHouse = {
  holdingId: 1,
  name: 'House',
  kind: 'real-estate',
  valuation: 'manual',
  quantity: 1,
  unitMultiplier: 1,
  value: 1000,
}

const day = (date: string, holdings: readonly unknown[]) => ({
  date: `${date}T00:00:00.000Z`,
  baseCurrency: 'EUR',
  breakdown: { holdings },
})

const read = async (args: Record<string, unknown>, stored: readonly ReturnType<typeof day>[]) => {
  const { cms, tools } = toolsAnswering(({ path, search }: Call) => {
    if (path === '/api/user-settings/mine') {
      return { body: { baseCurrency: 'EUR', timeZone: 'Europe/Bucharest' } }
    }
    if (path === '/api/snapshots') {
      const from = search.get('where[date][greater_than_equal]') ?? ''
      const to = search.get('where[date][less_than_equal]') ?? ''
      const within = stored.filter(({ date }) => date >= from && date <= to)
      return page(
        within
          .sort((a, b) => a.date.localeCompare(b.date) * (search.get('sort') === 'date' ? 1 : -1))
          .slice(0, 1),
      )
    }
    return page(path === '/api/holdings' ? [house(1500)] : [])
  })
  return { answer: jsonOf(await called(tools, 'net_worth_change', args)), calls: cms.calls }
}

describe('net_worth_change', () => {
  it('says what values by hand and removed holdings did in a week', async () => {
    const before = day('2026-07-31', [storedHouse, share(2, 'Gone', 20)])
    const { answer } = await read({}, [before, day('2026-08-03', [storedHouse])])
    expect(answer).toMatchObject({
      baseCurrency: 'EUR',
      period: '7d',
      firstDay: '2026-08-01',
      lastDay: '2026-08-07',
      change: {
        from: 1200,
        to: 1500,
        market: 0,
        traded: -200,
        revalued: 500,
        comparedFrom: '2026-07-31',
        comparedTo: '2026-08-07',
      },
      roseMost: [],
      holdingsNotCompared: 0,
    })
  })

  it('compares two stored days for a month that is over, and gives a deleted holding no id', async () => {
    const { answer } = await read({ period: 'last-month' }, [
      day('2026-06-30', [share(2, 'Gone', 20)]),
      day('2026-07-31', [share(2, 'Gone', 25)]),
    ])
    expect(answer).toMatchObject({
      firstDay: '2026-07-01',
      lastDay: '2026-07-31',
      change: { from: 200, to: 250, changePct: 25, market: 50 },
      roseMost: [{ name: 'Gone', amount: 50, changePct: 25, note: expect.any(String) }],
    })
    expect(JSON.stringify(answer)).not.toContain('"holdingId"')
  })

  it('says that a holding without a price at one end is in neither total', async () => {
    const unvalued = { ...storedHouse, value: null }
    const { answer } = await read({}, [day('2026-07-31', [unvalued, share(2, 'Gone', 20)])])
    expect(answer).toMatchObject({
      change: { from: 200, to: 0 },
      notCompared: ['House'],
      note: expect.stringContaining('in neither'),
    })
  })

  it('starts on the first stored day of a young ledger', async () => {
    const { answer } = await read({ period: '30d' }, [day('2026-08-05', [storedHouse])])
    expect(answer).toMatchObject({ change: { comparedFrom: '2026-08-05', revalued: 500 } })
  })

  it('gives no figure without a day to compare', async () => {
    const { answer } = await read({}, [])
    expect(answer).toMatchObject({ change: null, note: expect.stringContaining('Do not estimate') })
  })
})
