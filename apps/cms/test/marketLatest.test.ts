import { DatabaseSync } from 'node:sqlite'
import { APP_SURFACE_HEADER, MEMBER_SURFACE } from '@portfolio/shared'
import type { PayloadRequest } from 'payload'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakePayload, type OwnedRow } from './fakes/payload'

const env: { D1?: D1Database } = {}

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env }) }))

const { latestMarket, marketLatest } = await import('../src/marketLatest')

const BOB = 2

const CAROL = 5

const SCHEMA = `
CREATE TABLE prices (id integer PRIMARY KEY, symbol text NOT NULL, price numeric NOT NULL,
  currency text NOT NULL, source text, fetched_at text NOT NULL, checked_at text,
  split_at text, split_ratio numeric);
CREATE UNIQUE INDEX symbol_fetchedAt_idx ON prices (symbol, fetched_at);
CREATE TABLE fx_rates (id integer PRIMARY KEY, base text NOT NULL, quote text NOT NULL,
  rate numeric NOT NULL, source text, fetched_at text NOT NULL, checked_at text);
CREATE UNIQUE INDEX base_quote_fetchedAt_idx ON fx_rates (base, quote, fetched_at);
`

interface Ledger {
  readonly db: D1Database
  readonly statements: string[]
  readonly plan: (query: string, ...values: unknown[]) => readonly string[]
}

const ledgerOf = (): Ledger => {
  const sqlite = new DatabaseSync(':memory:')
  const statements: string[] = []
  sqlite.exec(SCHEMA)
  const day = (n: number, hour = 12): string => new Date(Date.UTC(2026, 11, n, hour)).toISOString()
  const price = sqlite.prepare(
    'INSERT INTO prices (symbol, price, currency, source, fetched_at, checked_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
  for (let n = 1; n <= 10; n += 1) {
    price.run('AAPL', 100 + n, 'USD', 'yahoo', day(n), day(n, 13))
    price.run('TSLA', 200 + n, 'USD', 'yahoo', day(n), day(n, 13))
  }
  price.run('SNN.RO', 50, 'RON', 'bvb', day(3), day(3))
  const rate = sqlite.prepare(
    'INSERT INTO fx_rates (base, quote, rate, source, fetched_at, checked_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
  for (let n = 1; n <= 10; n += 1) {
    rate.run('EUR', 'USD', 1 + n / 100, 'ecb', day(n), day(n))
    rate.run('EUR', 'RON', 5 + n / 100, 'ecb', day(n), day(n))
  }
  rate.run('USD', 'GBP', 0.8, 'frankfurter', day(2), day(2))

  const prepare = (query: string) => {
    let bound: unknown[] = []
    const statement = {
      bind: (...values: unknown[]) => {
        bound = values
        return statement
      },
      all: () => {
        statements.push(query)
        return Promise.resolve({
          results: sqlite.prepare(query).all(...(bound as (string | number)[])),
        })
      },
    }
    return statement
  }
  const db = {
    prepare,
    batch: (batch: readonly { all: () => Promise<unknown> }[]) =>
      Promise.all(batch.map((statement) => statement.all())),
  } as unknown as D1Database

  return {
    db,
    statements,
    plan: (query, ...values) =>
      sqlite
        .prepare(`EXPLAIN QUERY PLAN ${query}`)
        .all(...(values as string[]))
        .map((row) => String(row['detail'])),
  }
}

const holdingsOf: readonly OwnedRow[] = [
  { id: 10, owner: BOB, collection: 'holdings', symbol: 'AAPL' } as unknown as OwnedRow,
  { id: 12, owner: BOB, collection: 'research', quoteSymbol: 'SNN.RO' } as unknown as OwnedRow,
  { id: 13, owner: CAROL, collection: 'holdings', symbol: 'TSLA' } as unknown as OwnedRow,
]

const member = { id: BOB, role: 'member', status: 'active' }

const keyed = { ...member, _strategy: 'personal-api-key', _apiKey: { id: 7, scope: 'read' } }

const owner = { id: 1, role: 'owner', status: 'active' }

const agent = { id: 3, role: 'agent', status: 'active' }

const ask = async (
  user: unknown,
  search: string,
  headers: Headers = new Headers(),
): Promise<Response> => {
  const { req } = createFakePayload(holdingsOf, null)
  const asked = { ...req, headers, searchParams: new URLSearchParams(search), user }
  return await marketLatest.handler(asked as unknown as PayloadRequest)
}

const bodyOf = async (
  response: Response,
): Promise<{ prices: Record<string, unknown>[]; fxRates: Record<string, unknown>[] }> =>
  (await response.json()) as never

const symbolsIn = async (response: Response): Promise<readonly unknown[]> =>
  (await bodyOf(response)).prices.map((row) => row['symbol'])

let ledger: Ledger

beforeEach(() => {
  ledger = ledgerOf()
  env.D1 = ledger.db
})

describe('the newest stored price and rate', () => {
  it('answers the newest row of each symbol and of each stored pair, in one batch', async () => {
    const { fxRates, prices } = await latestMarket(ledger.db, ['AAPL', 'TSLA', 'NOPE'], null)

    expect(prices).toEqual([
      expect.objectContaining({
        symbol: 'AAPL',
        price: 110,
        fetchedAt: '2026-12-10T12:00:00.000Z',
      }),
      expect.objectContaining({
        symbol: 'TSLA',
        price: 210,
        checkedAt: '2026-12-10T13:00:00.000Z',
      }),
    ])
    expect(fxRates.map((row) => `${row['base']}/${row['quote']} ${row['rate']}`)).toEqual([
      'EUR/RON 5.1',
      'EUR/USD 1.1',
      'USD/GBP 0.8',
    ])
    expect(prices[0]).toHaveProperty('id')
    expect(ledger.statements).toHaveLength(2)
  })

  it('answers the newest row older than `before` when asked for one', async () => {
    const { fxRates, prices } = await latestMarket(ledger.db, ['AAPL'], '2026-12-05T00:00:00.000Z')

    expect(prices.map((row) => row['price'])).toEqual([104])
    expect(fxRates.find((row) => row['quote'] === 'USD')?.['rate']).toBe(1.04)
    expect(fxRates.some((row) => row['quote'] === 'GBP')).toBe(true)
  })

  it('reads only the rates when no symbol is asked for', async () => {
    const { fxRates, prices } = await latestMarket(ledger.db, [], null)

    expect(prices).toEqual([])
    expect(fxRates).toHaveLength(3)
    expect(ledger.statements).toHaveLength(1)
  })

  it('reads only the prices when the caller says fx=0', async () => {
    const body = await bodyOf(await ask(agent, 'symbols=AAPL&fx=0'))

    expect(body.prices.map((row) => row['symbol'])).toEqual(['AAPL'])
    expect(body.fxRates).toEqual([])
    expect(ledger.statements).toHaveLength(1)
    expect(ledger.statements[0]).toContain('FROM json_each(?) AS wanted')
  })

  it('probes the unique indexes rather than scanning either table', async () => {
    await latestMarket(ledger.db, ['AAPL'], '2026-12-05T00:00:00.000Z')
    const [prices = '', fx = ''] = ledger.statements
    const codes = JSON.stringify(['EUR', 'USD'])
    const details = [
      ...ledger.plan(prices, JSON.stringify(['AAPL']), '2026-12-05'),
      ...ledger.plan(fx, codes, codes, '2026-12-05'),
    ]

    expect(details.filter((detail) => detail.startsWith('SCAN'))).toEqual([
      'SCAN wanted VIRTUAL TABLE INDEX 1:',
      'SCAN b VIRTUAL TABLE INDEX 1:',
      'SCAN q VIRTUAL TABLE INDEX 1:',
    ])
    expect(details).toContain(
      'SEARCH p USING INDEX symbol_fetchedAt_idx (symbol=? AND fetched_at=?)',
    )
    expect(details).toContain(
      'SEARCH f USING INDEX base_quote_fetchedAt_idx (base=? AND quote=? AND fetched_at=?)',
    )
  })
})

describe('who reads which prices through the endpoint', () => {
  it('gives a member the symbols they hold or watch and nothing else', async () => {
    expect(await symbolsIn(await ask(member, 'symbols=AAPL,SNN.RO,TSLA'))).toEqual([
      'AAPL',
      'SNN.RO',
    ])
  })

  it('answers a stranger’s symbol exactly as it answers one never stored', async () => {
    const stranger = await bodyOf(await ask(member, 'symbols=TSLA'))
    const unknown = await bodyOf(await ask(member, 'symbols=NEVER.STORED'))

    expect(stranger).toEqual(unknown)
    expect(stranger.prices).toEqual([])
  })

  it('gives a member every symbol they hold or watch when no symbol is named', async () => {
    expect(await symbolsIn(await ask(member, ''))).toEqual(['AAPL', 'SNN.RO'])
    expect(await symbolsIn(await ask(keyed, ''))).toEqual(['AAPL', 'SNN.RO'])
    expect(await symbolsIn(await ask(agent, ''))).toEqual([])
    expect(await symbolsIn(await ask(owner, ''))).toEqual([])
  })

  it('holds a personal key to the same symbols as its holder', async () => {
    expect(await symbolsIn(await ask(keyed, 'symbols=AAPL,TSLA'))).toEqual(['AAPL'])
  })

  it('holds the owner to their own symbols when they come through the app', async () => {
    const app = new Headers({ [APP_SURFACE_HEADER]: MEMBER_SURFACE })
    const ownerHoldings = await ask({ ...owner, id: BOB }, 'symbols=AAPL,TSLA', app)

    expect(await symbolsIn(ownerHoldings)).toEqual(['AAPL'])
  })

  it('gives the prices worker and the operator every symbol', async () => {
    expect(await symbolsIn(await ask(agent, 'symbols=AAPL,TSLA'))).toEqual(['AAPL', 'TSLA'])
    expect(await symbolsIn(await ask(owner, 'symbols=AAPL,TSLA'))).toEqual(['AAPL', 'TSLA'])
  })

  it('gives every reader the stored rates', async () => {
    expect((await bodyOf(await ask(member, 'symbols='))).fxRates).toHaveLength(3)
  })

  it('refuses anyone signed out, suspended or unconfirmed', async () => {
    expect((await ask(null, 'symbols=AAPL')).status).toBe(401)
    expect((await ask({ ...member, status: 'suspended' }, 'symbols=AAPL')).status).toBe(403)
    expect((await ask({ ...member, _verified: false }, 'symbols=AAPL')).status).toBe(403)
  })

  it('refuses an unreadable `before` and an oversized symbol list', async () => {
    expect((await ask(agent, 'symbols=AAPL&before=yesterday')).status).toBe(400)
    const many = Array.from({ length: 501 }, (_, index) => `S${index}`).join(',')
    expect((await ask(agent, `symbols=${many}`)).status).toBe(400)
  })
})
