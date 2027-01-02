import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Answer, page, type Reply } from './fakes/cms'
import { called, jsonOf, textOf, toolsAnswering } from './fakes/server'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime('2026-12-24T09:00:00.000Z')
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

const LOAN = { ...FUND, id: 6, name: 'Loan', kind: 'liability' }

const RECORDED = {
  id: 9,
  holding: 4,
  type: 'buy',
  date: '2026-06-01T00:00:00.000Z',
  quantity: 2,
  amount: 200,
  currency: 'EUR',
  changesHolding: false,
  createdAt: '2026-12-10T09:00:00.100Z',
}

const buy = (date: string, quantity: number, amount: number, holdingId = 4) => ({
  holdingId,
  type: 'buy',
  date,
  quantity,
  amount,
  currency: 'EUR',
})

const ROWS = [
  buy('2026-07-01', 3, 330),
  buy('2026-06-01', 2, 200),
  buy('2026-06-01', 1, 10, 6),
  buy('2027-02-01', 1, 10),
  { holdingId: 4, type: 'sell', date: '2026-08-01', amount: 10, currency: 'EUR' },
  { holdingId: 4, type: 'dividend', date: '2026-08-01', amount: 0, currency: 'EUR' },
]

type Sent = readonly { readonly requestId: string }[]

const entriesIn = (body: unknown): Sent => (body as { entries: Sent }).entries

const savedAll = (body: unknown): Reply => ({
  body: { outcomes: entriesIn(body).map(({ requestId }) => ({ requestId })) },
})

const ledger = (save: Answer = ({ body }) => savedAll(body)) =>
  toolsAnswering((call) => {
    if (call.method === 'POST') {
      return save(call)
    }
    switch (call.path) {
      case '/api/transactions':
        return page([RECORDED])
      case '/api/holdings':
        return page([FUND, LOAN])
      case '/api/market-history':
        return page([{ series: 'EUR-USD', days: { '2026-07-01': 1.1 } }])
      case MARKET_LATEST_PATH:
        return { body: { prices: [], fxRates: [] } }
      default:
        return { body: { baseCurrency: 'EUR' } }
    }
  })

const run = async (args: Record<string, unknown>, save?: Answer) => {
  const { cms, tools } = ledger(save)
  const result = await called(tools, 'import_transactions', args)
  return { result, writes: cms.calls.filter(({ method }) => method === 'POST') }
}

const planKeyFor = async (rows: readonly unknown[]): Promise<string> => {
  const { result } = await run({ rows })
  return (jsonOf(result) as { planKey: string }).planKey
}

describe('import_transactions', () => {
  it('previews what is new, recorded and wrong, and saves nothing', async () => {
    const { result, writes } = await run({ rows: ROWS })

    expect(writes).toEqual([])
    expect(jsonOf(result)).toMatchObject({
      saved: false,
      planKey: expect.any(String),
      counts: { new: 1, alreadyRecorded: 1, problem: 4 },
      holdings: [{ holdingId: 4, newTransactions: 1, quantityHeld: 5, returnKnown: true }],
      alreadyRecordedRows: [2],
      problems: [
        { row: 3, problem: expect.stringContaining('debt') },
        { row: 4, problem: expect.stringContaining('not come yet') },
        { row: 5, problem: expect.stringContaining('quantity') },
        { row: 6, problem: expect.stringContaining('amount above zero') },
      ],
      note: expect.stringContaining('Nothing is saved yet'),
    })
  })

  it('keeps the tax and the note of income, and takes a tax for nothing else', async () => {
    const dividend = {
      holdingId: 4,
      type: 'dividend',
      date: '2026-08-01',
      amount: 85,
      currency: 'EUR',
      taxWithheld: 15,
      notes: 'Final dividend',
    }
    const planKey = await planKeyFor([dividend])
    const { writes } = await run({ rows: [dividend], planKey })
    expect(writes[0]?.body).toMatchObject({
      entries: [{ amount: 85, taxWithheld: 15, notes: 'Final dividend' }],
    })

    const { result } = await run({ rows: [{ ...buy('2026-07-01', 3, 330), taxWithheld: 1 }] })
    expect(textOf(result)).toContain('Row 1, taxWithheld')
  })

  it('knows the return with a trade in another currency, at the stored rate of its day', async () => {
    const inDollars = buy('2026-07-01', 3, 330)
    const { result } = await run({ rows: [{ ...inDollars, currency: 'USD' }] })

    expect(jsonOf(result)).toMatchObject({ holdings: [{ newTransactions: 1, returnKnown: true }] })
  })

  it('says why the trades of a holding do not add up', async () => {
    const { result } = await run({ rows: [buy('2026-07-01', 9, 990)] })

    expect(jsonOf(result)).toMatchObject({
      holdings: [{ returnKnown: false, note: expect.stringContaining('do not add up') }],
    })
  })

  it('saves the previewed rows as history that leaves the holding alone', async () => {
    const planKey = await planKeyFor(ROWS)
    const { result, writes } = await run({ rows: ROWS, planKey })

    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({
      path: '/api/transactions/import',
      body: {
        entries: [
          {
            holding: 4,
            type: 'buy',
            date: '2026-07-01T00:00:00.000Z',
            quantity: 3,
            amount: 330,
            currency: 'EUR',
            requestId: `${planKey.slice(0, 36)}:0`,
          },
        ],
      },
    })
    expect(jsonOf(result)).toMatchObject({ saved: true, counts: { new: 1, failed: 0 } })
    expect(jsonOf(result)).not.toHaveProperty('planKey')
  })

  it('refuses rows that differ from the preview', async () => {
    const planKey = await planKeyFor(ROWS)
    const { result, writes } = await run({ rows: [buy('2026-07-01', 3, 331)], planKey })

    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('nothing was saved')
    expect(writes).toEqual([])
  })

  it('saves part by part, the oldest first, and names the rows that a failed part left', async () => {
    const rows = Array.from({ length: 60 }, (_, at) => buy('2026-07-01', 1, 1000 - at))
    const planKey = await planKeyFor(rows)
    let parts = 0
    const { result, writes } = await run({ rows, planKey }, ({ body }) => {
      parts += 1
      return parts === 1
        ? savedAll(body)
        : { status: 429, body: { errors: [{ message: 'Too many imports.' }] } }
    })

    expect(writes.map(({ body }) => entriesIn(body).length)).toEqual([50, 10])
    const answer = jsonOf(result) as { failures: readonly { row: number; failure: string }[] }
    expect(answer).toMatchObject({ saved: true, counts: { new: 60, failed: 10 } })
    expect(answer.failures[0]).toEqual({ row: 51, failure: expect.stringContaining('Too many') })
  })

  it('asks for the same planKey when the ledger gave no answer', async () => {
    const planKey = await planKeyFor(ROWS)
    const { result } = await run({ rows: ROWS, planKey }, () => {
      throw new Error('timed out')
    })

    expect(jsonOf(result)).toMatchObject({
      saved: false,
      failures: [{ row: 1, failure: expect.stringContaining('did not confirm') }],
      note: expect.stringContaining('the same planKey once more'),
    })
  })

  it('passes a refusal of the whole save on', async () => {
    const planKey = await planKeyFor(ROWS)
    const { result } = await run({ rows: ROWS, planKey }, () => ({
      status: 403,
      body: { errors: [{ message: 'This key can only read.' }] },
    }))

    expect(result.isError).toBe(true)
  })

  it('offers no key when nothing is new', async () => {
    const { result } = await run({ rows: [buy('2026-06-01', 2, 200)] })

    expect(jsonOf(result)).not.toHaveProperty('planKey')
    expect(jsonOf(result)).toMatchObject({ note: expect.stringContaining('nothing to save') })
  })
})
