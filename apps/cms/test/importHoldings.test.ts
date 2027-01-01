import type { ImportAnswer } from '@portfolio/shared'
import { type PayloadRequest, ValidationError, type Where } from 'payload'
import { describe, expect, it, vi } from 'vitest'
import { importHoldings } from '../src/auth/importHoldings'

const MEMBER = 2

const ACCOUNT = 10

const member = { id: MEMBER, collection: 'users', role: 'member', status: 'active' }

const AAPL = {
  collection: 'holdings',
  owner: MEMBER,
  id: 20,
  account: ACCOUNT,
  name: 'Apple',
  valuation: 'price-feed',
  symbol: 'AAPL',
  quantity: 3,
  costBasis: { amount: 400, currency: 'USD' },
  updatedAt: '2026-12-01T08:00:00.000Z',
}

const LEDGER: readonly Record<string, unknown>[] = [
  { collection: 'accounts', owner: MEMBER, id: ACCOUNT, archived: false },
  { collection: 'accounts', owner: MEMBER, id: 11, archived: true },
  { collection: 'accounts', owner: 3, id: 12, archived: false },
  AAPL,
  { collection: 'holdings', owner: 3, id: 21, account: 12, name: 'Theirs', quantity: 1 },
  // Any symbol with a stored price resolves without asking a price source.
  ...['VWCE.DE', 'BAD'].map((symbol) => ({
    collection: 'prices',
    symbol,
    price: 100,
    checkedAt: new Date().toISOString(),
  })),
]

const matches = (row: Record<string, unknown>, where: Where): boolean =>
  Object.entries(where).every(([field, rule]) => {
    if (field === 'and') {
      return (rule as Where[]).every((child) => matches(row, child))
    }
    const { equals, exists } = rule as { equals?: unknown; exists?: boolean }
    return exists === undefined
      ? row[field] === equals
      : (row[field] !== undefined && row[field] !== null) === exists
  })

const staged = (user: unknown = member, rows = LEDGER) => {
  const ledger = [...rows]
  const writes: Record<string, unknown>[] = []
  const errors: unknown[] = []
  const save = (args: Record<string, unknown>) => {
    const { context } = args['req'] as PayloadRequest
    writes.push({ ...args, claim: context['staleWriteClaim'] })
    const data = args['data'] as Record<string, unknown>
    if (data['symbol'] === 'BAD') {
      throw new ValidationError({
        collection: 'holdings',
        errors: [{ message: 'The ledger is full.', path: 'owner' }],
      })
    }
    if (data['name'] === 'Broken') {
      throw new Error('D1_ERROR: secret detail')
    }
    const twin = ledger.some((row) => 'requestId' in row && row['requestId'] === data['requestId'])
    if (args['id'] === undefined && twin) {
      throw new Error('D1_ERROR: UNIQUE constraint failed')
    }
    const id = (args['id'] as number | undefined) ?? 100 + writes.length
    const at = ledger.findIndex((row) => row['collection'] === 'holdings' && row['id'] === id)
    const saved = { ...(ledger[at] ?? { collection: 'holdings' }), ...data, id }
    ledger.splice(at === -1 ? ledger.length : at, 1, saved)
    return Promise.resolve(saved)
  }
  const send = async (body: unknown) => {
    const text = JSON.stringify(body)
    const response = await importHoldings.handler({
      body: text,
      context: {},
      headers: new Headers({ 'Content-Type': 'application/json' }),
      method: 'POST',
      payload: {
        create: async (args: Record<string, unknown>) => save(args),
        update: async (args: Record<string, unknown>) => save(args),
        find: ({ collection, where }: { collection: string; where: Where }) =>
          Promise.resolve({
            docs: ledger.filter((row) => row['collection'] === collection && matches(row, where)),
          }),
        logger: { error: (entry: unknown) => errors.push(entry), warn: () => undefined },
      },
      text: () => Promise.resolve(text),
      user,
    } as unknown as PayloadRequest)
    return { status: response.status, body: (await response.json()) as ImportAnswer }
  }
  return { errors, ledger, send, writes }
}

const ROWS = [
  { symbol: 'AAPL', quantity: 5 },
  { symbol: 'VWCE.DE', name: 'World ETF', kind: 'etf', quantity: 12.5 },
  { name: 'Cash', kind: 'cash', manualValue: { amount: 900, currency: 'RON' } },
]

describe('previewing an import', () => {
  it('says what each row would do, and saves nothing', async () => {
    const { send, writes } = staged()
    const { status, body } = await send({ accountId: ACCOUNT, rows: ROWS })

    expect(status).toBe(200)
    expect(body.lines.map((line) => line.action)).toEqual(['update', 'create', 'create'])
    expect(body.outcomes).toBeNull()
    expect(writes).toEqual([])
  })

  it('reports a symbol of the wrong shape as a problem without asking a price source', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch')
    const { body } = await staged().send({
      accountId: null,
      rows: [{ symbol: 'A B', quantity: 1 }],
    })

    expect(body.lines[0]).toMatchObject({ action: 'problem', problem: 'symbol' })
    expect(fetched).not.toHaveBeenCalled()
    fetched.mockRestore()
  })
})

describe('saving an import', () => {
  it('writes the previewed rows as the member, and finds nothing to do the second time', async () => {
    const { ledger, send, writes } = staged()
    const { planKey } = (await send({ accountId: ACCOUNT, rows: ROWS })).body
    const { body } = await send({ accountId: ACCOUNT, rows: ROWS, planKey })

    expect(body.outcomes).toEqual([
      { row: 1, holdingId: 20 },
      { row: 2, holdingId: 102 },
      { row: 3, holdingId: 103 },
    ])
    expect(writes.every((write) => write['overrideAccess'] === false)).toBe(true)
    expect(writes[0]).toMatchObject({
      id: 20,
      data: { quantity: 5 },
      claim: { id: 20, expected: AAPL.updatedAt },
    })
    expect(writes[1]?.['data']).toMatchObject({
      owner: MEMBER,
      account: ACCOUNT,
      valuation: 'price-feed',
      symbol: 'VWCE.DE',
      quantity: 12.5,
    })
    expect(writes[2]?.['data']).toMatchObject({
      valuation: 'manual',
      manualValue: { amount: 900, currency: 'RON', asOf: expect.any(String) },
    })
    expect(ledger.filter((row) => row['owner'] === MEMBER && 'quantity' in row)).toHaveLength(3)

    const again = (await send({ accountId: ACCOUNT, rows: ROWS })).body
    expect(again.lines.map((line) => line.action)).toEqual(['unchanged', 'unchanged', 'unchanged'])
  })

  it('refuses the key of another plan and saves nothing', async () => {
    const { ledger, send, writes } = staged()
    const { planKey } = (await send({ accountId: ACCOUNT, rows: ROWS })).body

    expect((await send({ accountId: ACCOUNT, rows: ROWS.slice(1), planKey })).status).toBe(409)
    ledger.splice(ledger.indexOf(AAPL), 1, { ...AAPL, quantity: 4 })
    expect((await send({ accountId: ACCOUNT, rows: ROWS, planKey })).status).toBe(409)
    expect(writes).toEqual([])
  })

  it('creates each holding once when the same save arrives twice at once', async () => {
    const { ledger, send } = staged()
    const rows = ROWS.slice(1)
    const { planKey } = (await send({ rows })).body
    const saves = await Promise.all([send({ rows, planKey }), send({ rows, planKey })])

    expect(saves.map((save) => save.status)).toEqual([200, 200])
    expect(saves[1]?.body.outcomes).toEqual(saves[0]?.body.outcomes)
    expect(ledger.filter((row) => row['name'] === 'World ETF')).toHaveLength(1)
  })

  it('refuses the save when a symbol the preview refused would now be created', async () => {
    const { ledger, send, writes } = staged()
    const rows = [{ symbol: 'NOPE', quantity: 1 }]
    const fetched = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('{}', { status: 404 })))
    const preview = (await send({ rows })).body
    expect(preview.lines[0]).toMatchObject({ action: 'problem', problem: 'symbol' })

    const checkedAt = new Date().toISOString()
    ledger.push({ collection: 'prices', symbol: 'NOPE', price: 1, checkedAt })
    expect((await send({ rows, planKey: preview.planKey })).status).toBe(409)
    expect(writes).toEqual([])
    fetched.mockRestore()
  })

  it('saves after midnight what was previewed before it, and not days later', async () => {
    const at = (time: string) => vi.setSystemTime(new Date(time))
    vi.useFakeTimers({ toFake: ['Date'] })
    const manualValue = { amount: 900, currency: 'RON', asOf: '2026-01-05T00:00:00.000Z' }
    const cash = { ...AAPL, id: 22, name: 'Cash', symbol: null, valuation: 'manual', manualValue }
    const { send, writes } = staged(member, [...LEDGER, cash])
    const body = { accountId: ACCOUNT, rows: ROWS.slice(2) }

    at('2026-12-24T23:59:00.000Z')
    const { planKey } = (await send(body)).body
    at('2026-12-27T00:01:00.000Z')
    expect((await send({ ...body, planKey })).status).toBe(409)
    at('2026-12-25T00:01:00.000Z')
    expect((await send({ ...body, planKey })).body.outcomes).toEqual([{ row: 1, holdingId: 22 }])
    expect(writes[0]?.['data']).toEqual({ manualValue: { asOf: expect.any(String) } })
    vi.useRealTimers()
  })

  it('goes on after a row that is refused, and keeps the detail of a fault to itself', async () => {
    const { errors, send } = staged()
    const rows = [
      { symbol: 'BAD', quantity: 1 },
      { name: 'Broken', manualValue: { amount: 1, currency: 'EUR' } },
      { name: 'Fine', manualValue: { amount: 1, currency: 'EUR' } },
    ]
    const { planKey } = (await send({ rows })).body
    const { body } = await send({ rows, planKey })

    expect(body.outcomes).toEqual([
      { row: 1, failure: 'The ledger is full.' },
      { row: 2, failure: 'This row could not be saved.' },
      { row: 3, holdingId: 103 },
    ])
    expect(errors).toHaveLength(1)
  })
})

describe('who may import, and into what', () => {
  it.each([
    ['nobody signed in', null, 401],
    ['a read key', { ...member, _apiKey: { id: 1, scope: 'read' } }, 403],
    ['a suspended member', { ...member, status: 'suspended' }, 403],
  ])('refuses %s', async (_who, user, status) => {
    expect((await staged(user).send({ rows: ROWS })).status).toBe(status)
  })

  it('takes a read-write key', async () => {
    const key = { ...member, _apiKey: { id: 1, scope: 'read-write' } }
    expect((await staged(key).send({ rows: ROWS.slice(1) })).status).toBe(200)
  })

  it.each([
    ['an account of somebody else', { accountId: 12, rows: ROWS }, 404],
    ['an account id that is not one', { accountId: '10', rows: ROWS }, 404],
    ['an archived account', { accountId: 11, rows: ROWS }, 400],
    ['no rows', { rows: [] }, 400],
    ['too many rows', { rows: Array.from({ length: 201 }, () => ROWS[0]) }, 400],
  ])('refuses %s', async (_what, body, status) => {
    expect((await staged().send(body)).status).toBe(status)
  })
})

describe('importing a position that has ended', () => {
  it('adds it closed, and never over an open one', async () => {
    const { send, writes } = staged()
    const body = {
      accountId: ACCOUNT,
      rows: [
        { symbol: 'VWCE.DE', quantity: 0, closedOn: '2026-05-02' },
        { symbol: 'AAPL', quantity: 0, closedOn: '2026-05-02' },
        { name: 'Bond', symbol: 'BND', quantity: 0, closedOn: '2026-02-31' },
      ],
    }
    const { body: preview } = await send(body)
    expect(preview.lines).toMatchObject([
      { action: 'create' },
      { action: 'problem', problem: 'ambiguous' },
      { action: 'problem', problem: 'closed-on' },
    ])
    await send({ ...body, planKey: preview.planKey })
    // The same save sent twice comes to the same holding.
    const { body: again } = await send({ ...body, planKey: preview.planKey })
    expect(again.outcomes).toEqual([{ row: 1, holdingId: 101 }])
    expect(writes[0]).toMatchObject({ data: { closedAt: '2026-05-02T00:00:00.000Z', quantity: 0 } })
  })
})
