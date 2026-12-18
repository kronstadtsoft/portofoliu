import { CURRENCY_CODES, MARKET_SYMBOLS_PER_REQUEST } from '@portfolio/shared'
import type { Endpoint, PayloadRequest } from 'payload'
import { ownedSymbols } from './access/priceFetchLog'
import { crossTenantReach } from './access/surface'
import { ownRows } from './access/tenant'
import { FORBIDDEN, NOT_ALLOWED, refusal } from './auth/mintKey'
import { database } from './env'

const BAD_REQUEST = 400

const UNAUTHORIZED = 401

const UNAVAILABLE = 503

const NOT_SIGNED_IN = 'You must be logged in to make this request.'

const TOO_MANY_SYMBOLS = `Ask for at most ${MARKET_SYMBOLS_PER_REQUEST} symbols at once.`

const BAD_BEFORE = '`before` must be a date and time, such as 2026-12-18T00:00:00.000Z.'

const PRICE_COLUMNS =
  'p.id, p.symbol, p.price, p.currency, p.source, ' +
  'p.fetched_at AS fetchedAt, p.checked_at AS checkedAt, ' +
  'p.split_at AS splitAt, p.split_ratio AS splitRatio'

const FX_COLUMNS =
  'f.id, f.base, f.quote, f.rate, f.source, f.fetched_at AS fetchedAt, f.checked_at AS checkedAt'

// One index probe per symbol and per currency pair: MAX on the unique (symbol, fetched_at) and
// (base, quote, fetched_at) indexes, then an equality lookup on the same index, so the cost
// follows the number of keys and never the number of rows stored. CROSS JOIN fixes the loop
// order; with a plain JOIN SQLite walks every rate of a base and runs the MAX for each row.
const pricesSql = (bounded: boolean): string =>
  `SELECT ${PRICE_COLUMNS} FROM json_each(?) AS wanted ` +
  'CROSS JOIN prices AS p ON p.symbol = wanted.value AND p.fetched_at = (' +
  'SELECT MAX(fetched_at) FROM prices WHERE symbol = wanted.value' +
  `${bounded ? ' AND fetched_at < ?' : ''}) ORDER BY p.symbol`

const fxSql = (bounded: boolean): string =>
  `SELECT ${FX_COLUMNS} FROM json_each(?) AS b CROSS JOIN json_each(?) AS q ` +
  'CROSS JOIN fx_rates AS f ON q.value <> b.value AND f.base = b.value AND f.quote = q.value ' +
  'AND f.fetched_at = (' +
  'SELECT MAX(fetched_at) FROM fx_rates WHERE base = b.value AND quote = q.value' +
  `${bounded ? ' AND fetched_at < ?' : ''}) ORDER BY f.base, f.quote`

interface LatestMarket {
  readonly prices: readonly Record<string, unknown>[]
  readonly fxRates: readonly Record<string, unknown>[]
}

const latestMarket = async (
  db: D1Database,
  symbols: readonly string[],
  before: string | null,
  rates = true,
): Promise<LatestMarket> => {
  const bounded = before !== null
  const tail = bounded ? [before] : []
  const codes = JSON.stringify(CURRENCY_CODES)
  const statements = [
    ...(symbols.length === 0
      ? []
      : [db.prepare(pricesSql(bounded)).bind(JSON.stringify(symbols), ...tail)]),
    ...(rates ? [db.prepare(fxSql(bounded)).bind(codes, codes, ...tail)] : []),
  ]

  if (statements.length === 0) {
    return { prices: [], fxRates: [] }
  }

  const answers = await db.batch<Record<string, unknown>>(statements)
  const [first, second] = answers.map((answer) => answer.results)

  return symbols.length === 0
    ? { prices: [], fxRates: first ?? [] }
    : { prices: first ?? [], fxRates: (rates ? second : undefined) ?? [] }
}

const symbolsParam = (raw: string | null): readonly string[] | null =>
  raw === null
    ? null
    : [
        ...new Set(
          raw
            .split(',')
            .map((symbol) => symbol.trim())
            .filter((symbol) => symbol !== ''),
        ),
      ]

const beforeParam = (raw: string | null): string | null | undefined => {
  if (raw === null || raw === '') {
    return null
  }
  const at = Date.parse(raw)
  return Number.isNaN(at) ? undefined : new Date(at).toISOString()
}

// The same rule as `prices.access.read`: a member reads the symbols their own holdings and
// research notes carry, and a symbol outside that set is left out exactly as one never stored is.
// Without `symbols`, a member gets every symbol they may read and a cross-tenant caller none.
const readableSymbols = async (
  req: PayloadRequest,
  asked: readonly string[] | null,
): Promise<readonly string[] | null> => {
  if (crossTenantReach(req)) {
    return asked ?? []
  }
  const scope = ownRows(req.user)
  if (scope === false) {
    return null
  }
  if (asked?.length === 0) {
    return []
  }
  const owned = await ownedSymbols(req, scope.owner.equals)
  return asked === null ? [...owned].sort() : asked.filter((symbol) => owned.has(symbol))
}

const marketLatest: Endpoint = {
  path: '/market/latest',
  method: 'get',
  handler: async (req) => {
    if (req.user === null) {
      return refusal(NOT_SIGNED_IN, UNAUTHORIZED)
    }
    const params = req.searchParams
    const asked = symbolsParam(params.get('symbols'))
    if (asked !== null && asked.length > MARKET_SYMBOLS_PER_REQUEST) {
      return refusal(TOO_MANY_SYMBOLS, BAD_REQUEST)
    }
    const before = beforeParam(params.get('before'))
    if (before === undefined) {
      return refusal(BAD_BEFORE, BAD_REQUEST)
    }
    const symbols = await readableSymbols(req, asked)
    if (symbols === null) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }
    const db = database()
    if (db === 'off-worker') {
      return refusal('The market data store is not reachable.', UNAVAILABLE)
    }
    return Response.json(await latestMarket(db, symbols, before, params.get('fx') !== '0'))
  },
}

export { latestMarket, marketLatest }
