import { MS_PER_DAY } from '@portfolio/shared'
import type { Endpoint } from 'payload'
import { machineReach } from './access/surface'
import { FORBIDDEN, NOT_ALLOWED, refusal } from './auth/mintKey'
import { database } from './env'

const KEEP_EVERY_ROW_DAYS = 90

const ROWS_PER_RUN = 10_000

const UNAVAILABLE = 503

// A row goes only when a later row of the same key falls on the same UTC day, so the last row
// of every day stays, and the newest row of a key, which has nothing later, can never go.
// Payload stores dates as ISO text, so `<date>U` sorts after every stamp of that day ('U' > 'T').
const thinSql = (table: 'prices' | 'fx_rates', sameKey: string): string =>
  `DELETE FROM ${table} WHERE id IN (SELECT t.id FROM ${table} AS t WHERE t.fetched_at < ? ` +
  `AND EXISTS (SELECT 1 FROM ${table} AS later WHERE ${sameKey} ` +
  "AND later.fetched_at > t.fetched_at AND later.fetched_at < substr(t.fetched_at, 1, 10) || 'U') " +
  'LIMIT ?)'

const PRICES_SQL = thinSql('prices', 'later.symbol = t.symbol')

const FX_SQL = thinSql('fx_rates', 'later.base = t.base AND later.quote = t.quote')

interface Thinned {
  readonly before: string
  readonly prices: number
  readonly fxRates: number
  readonly more: boolean
}

const thinMarket = async (db: D1Database, now: Date, limit = ROWS_PER_RUN): Promise<Thinned> => {
  const before = new Date(now.getTime() - KEEP_EVERY_ROW_DAYS * MS_PER_DAY).toISOString()
  const [prices, fxRates] = await db.batch([
    db.prepare(PRICES_SQL).bind(before, limit),
    db.prepare(FX_SQL).bind(before, limit),
  ])
  const deletedPrices = prices?.meta.changes ?? 0
  const deletedRates = fxRates?.meta.changes ?? 0

  return {
    before,
    prices: deletedPrices,
    fxRates: deletedRates,
    more: deletedPrices >= limit || deletedRates >= limit,
  }
}

const marketThin: Endpoint = {
  path: '/market/thin',
  method: 'post',
  handler: async (req) => {
    if (!machineReach(req.user)) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }

    const db = database()

    if (db === 'off-worker') {
      return refusal('The market data store is not reachable.', UNAVAILABLE)
    }

    return Response.json(await thinMarket(db, new Date()))
  },
}

export { marketThin, thinMarket }
