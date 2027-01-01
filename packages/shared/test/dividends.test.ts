import { describe, expect, it } from 'vitest'
import {
  type LedgerTransaction,
  type PayingHolding,
  readUnrecordedDividends,
  unrecordedDividends,
} from '../src/index'

const TODAY = '2026-12-26'
const PAID = { day: '2026-12-10', amount: 0.75, currency: 'EUR' } as const
const market = {
  dividends: new Map([['ASML.AS', PAID]]),
  splits: new Map<string, { at: string; ratio: number }>(),
}

const holding = (over: Partial<PayingHolding> = {}): PayingHolding => ({
  id: 1,
  name: 'ASML',
  symbol: 'ASML.AS',
  valuation: 'price-feed',
  lifecycle: 'active',
  closedAt: null,
  createdAt: '2026-01-05T10:00:00.000Z',
  quantity: 12,
  unitMultiplier: null,
  splitDecisions: {},
  splitRatios: {},
  dividendSkipped: null,
  ...over,
})

const entry = (over: Partial<LedgerTransaction>): LedgerTransaction => ({
  id: 1,
  holdingId: 1,
  type: 'buy',
  day: '2026-12-15',
  quantity: 2,
  amount: 100,
  currency: 'EUR',
  changesHolding: true,
  notes: null,
  taxWithheld: null,
  recordedAt: null,
  updatedAt: null,
  ...over,
})

const found = (
  over: Partial<PayingHolding> = {},
  entries: readonly LedgerTransaction[] = [],
  day = TODAY,
) => unrecordedDividends([holding(over)], entries, market, day)

describe('dividends nobody recorded', () => {
  it('states what a dividend was worth for the units held', () => {
    expect(found()).toEqual([
      {
        holdingId: 1,
        name: 'ASML',
        day: '2026-12-10',
        perUnit: 0.75,
        units: 12,
        amount: 9,
        currency: 'EUR',
      },
    ])
  })

  it('takes back the trades from the day on, whether or not they changed the holding', () => {
    const trades = [
      entry({ quantity: 2, day: '2026-12-10' }),
      entry({ quantity: 3, changesHolding: false }),
      entry({ quantity: 5, type: 'sell' }),
      entry({ quantity: 4, day: '2026-12-09' }),
    ]
    expect(found({}, trades)[0]).toMatchObject({ units: 12, amount: 9 })
    expect(found({}, trades.slice(0, 2))[0]).toMatchObject({ units: 7, amount: 5.25 })
    expect(found({ quantity: 2 }, trades.slice(0, 1))).toEqual([])
  })

  it('stays quiet once it is recorded or skipped', () => {
    expect(found({}, [entry({ type: 'dividend', quantity: null })])).toEqual([])
    expect(
      found({}, [entry({ type: 'dividend', quantity: null, day: '2026-12-09' })]),
    ).toHaveLength(1)
    expect(found({ dividendSkipped: '2026-12-10T00:00:00.000Z' })).toEqual([])
    expect(found({ dividendSkipped: '2026-09-10T00:00:00.000Z' })).toHaveLength(1)
  })

  it.each([
    ['a closed holding', { closedAt: '2026-12-20T00:00:00.000Z' }],
    ['one valued by hand', { valuation: 'manual' }],
    ['one that was not there on the day', { createdAt: '2026-12-10T08:00:00.000Z' }],
  ])('leaves out %s', (_, over) => {
    expect(found(over)).toEqual([])
  })

  it('counts a holding added late when a purchase shows it was held', () => {
    const late = { createdAt: '2026-12-20T08:00:00.000Z' }
    expect(found(late, [entry({ day: '2026-03-02', quantity: 12 })])).toHaveLength(1)
  })

  it('forgets an old one and waits for a coming one', () => {
    expect(found({}, [], '2027-03-20')).toHaveLength(1)
    expect(found({}, [], '2027-03-21')).toEqual([])
    expect(found({}, [], '2026-12-09')).toEqual([])
  })

  it('gives no amount after a later split, and nothing while one waits for its answer', () => {
    const at = '2026-12-14T14:30:00.000Z'
    const split = { ...market, splits: new Map([['ASML.AS', { at, ratio: 2 }]]) }
    expect(unrecordedDividends([holding()], [], split, TODAY)).toEqual([])
    const answered = holding({ splitDecisions: { [at]: 'applied' }, splitRatios: { [at]: 2 } })
    expect(unrecordedDividends([answered], [], split, TODAY)[0]).toMatchObject({
      perUnit: null,
      units: null,
      amount: null,
    })
  })

  it('reads transactions only for holdings with a dividend, a few at a time', async () => {
    const asked: string[] = []
    const read = (filter: Record<string, string>) => {
      asked.push(...Object.values(filter))
      return Promise.resolve([])
    }
    await readUnrecordedDividends(read, [holding({ symbol: 'NONE' })], market, TODAY)
    expect(asked).toEqual([])
    const many = Array.from({ length: 60 }, (_, index) => holding({ id: index + 1 }))
    expect(await readUnrecordedDividends(read, many, market, TODAY)).toHaveLength(60)
    expect(asked.map((ids) => ids.split(',').length)).toEqual([50, 10])
  })
})
