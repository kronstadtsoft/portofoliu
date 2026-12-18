import { DatabaseSync } from 'node:sqlite'
import type { PayloadRequest } from 'payload'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env: {} }) }))

const { marketThin, thinMarket } = await import('../src/marketThin')

const SCHEMA = `
CREATE TABLE prices (id integer PRIMARY KEY, symbol text NOT NULL, price numeric NOT NULL,
  fetched_at text NOT NULL);
CREATE UNIQUE INDEX symbol_fetchedAt_idx ON prices (symbol, fetched_at);
CREATE INDEX prices_fetched_at_idx ON prices (fetched_at);
CREATE TABLE fx_rates (id integer PRIMARY KEY, base text NOT NULL, quote text NOT NULL,
  rate numeric NOT NULL, fetched_at text NOT NULL);
CREATE UNIQUE INDEX base_quote_fetchedAt_idx ON fx_rates (base, quote, fetched_at);
CREATE INDEX fx_rates_fetched_at_idx ON fx_rates (fetched_at);
`

const NOW = new Date('2026-12-18T12:00:00.000Z')

const at = (daysAgo: number, hour: number): string =>
  new Date(NOW.getTime() - daysAgo * 86_400_000 + (hour - 12) * 3_600_000).toISOString()

const ledgerOf = () => {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(SCHEMA)
  const price = sqlite.prepare('INSERT INTO prices (symbol, price, fetched_at) VALUES (?, ?, ?)')
  const rate = sqlite.prepare(
    'INSERT INTO fx_rates (base, quote, rate, fetched_at) VALUES (?, ?, ?, ?)',
  )
  for (const daysAgo of [200, 120, 91, 89, 1]) {
    for (const hour of [9, 12, 16]) {
      price.run('AAPL', 100 + hour, at(daysAgo, hour))
      rate.run('EUR', 'USD', 1 + hour / 100, at(daysAgo, hour))
    }
  }
  // A symbol nobody refreshes any more: three quotes on one old day, the last its newest row.
  for (const hour of [9, 12, 16]) {
    price.run('DELISTED', 5, at(300, hour))
  }
  const db = {
    prepare: (query: string) => ({
      bind: (...values: (string | number)[]) => ({
        run: () =>
          Promise.resolve({ meta: { changes: sqlite.prepare(query).run(...values).changes } }),
      }),
    }),
    batch: (statements: readonly { run: () => Promise<unknown> }[]) =>
      Promise.all(statements.map((statement) => statement.run())),
  } as unknown as D1Database
  const rows = (query: string) => sqlite.prepare(query).all()
  return { db, rows }
}

describe('thinMarket', () => {
  it('keeps the last row of each day past 90 days and every row inside them', async () => {
    const { db, rows } = ledgerOf()

    expect(await thinMarket(db, NOW)).toEqual({
      before: '2026-09-19T12:00:00.000Z',
      prices: 8,
      fxRates: 6,
      more: false,
    })
    expect(rows("SELECT fetched_at FROM prices WHERE symbol = 'AAPL' ORDER BY fetched_at")).toEqual(
      [
        { fetched_at: at(200, 16) },
        { fetched_at: at(120, 16) },
        { fetched_at: at(91, 16) },
        { fetched_at: at(89, 9) },
        { fetched_at: at(89, 12) },
        { fetched_at: at(89, 16) },
        { fetched_at: at(1, 9) },
        { fetched_at: at(1, 12) },
        { fetched_at: at(1, 16) },
      ],
    )
    expect(rows('SELECT COUNT(*) AS n FROM fx_rates')).toEqual([{ n: 9 }])
  })

  it('never deletes the newest row of a symbol, however old', async () => {
    const { db, rows } = ledgerOf()

    await thinMarket(db, NOW)

    expect(rows("SELECT fetched_at FROM prices WHERE symbol = 'DELISTED'")).toEqual([
      { fetched_at: at(300, 16) },
    ])
    expect(
      rows('SELECT symbol, MAX(fetched_at) AS newest FROM prices GROUP BY symbol ORDER BY symbol'),
    ).toEqual([
      { symbol: 'AAPL', newest: at(1, 16) },
      { symbol: 'DELISTED', newest: at(300, 16) },
    ])
  })

  it('stops at its bound and says there is more', async () => {
    const { db, rows } = ledgerOf()

    expect(await thinMarket(db, NOW, 3)).toMatchObject({ prices: 3, fxRates: 3, more: true })
    expect(rows('SELECT COUNT(*) AS n FROM prices')).toEqual([{ n: 15 }])

    await thinMarket(db, NOW, 3)
    await thinMarket(db, NOW, 3)

    expect(await thinMarket(db, NOW, 3)).toMatchObject({ prices: 0, fxRates: 0, more: false })
    expect(rows('SELECT COUNT(*) AS n FROM prices')).toEqual([{ n: 10 }])
  })

  it('answers only the machine identity', async () => {
    const member = { id: 2, role: 'member', status: 'active' }
    const response = await marketThin.handler({ user: member } as unknown as PayloadRequest)

    expect(response.status).toBe(403)
  })
})
