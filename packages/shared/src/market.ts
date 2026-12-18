import { chunks } from './chunks'
import { asRecord } from './json'

const MARKET_LATEST_PATH = '/api/market/latest'

const MARKET_SYMBOLS_PER_REQUEST = 500

type Row = Readonly<Record<string, unknown>>

interface MarketRows {
  readonly prices: readonly Row[]
  readonly fxRates: readonly Row[]
}

const rowsOf = (value: unknown): readonly Row[] =>
  Array.isArray(value)
    ? value.flatMap((entry: unknown) => {
        const row = asRecord(entry)
        return row === undefined ? [] : [row]
      })
    : []

const marketQuery = (symbols: readonly string[] | null, before: string | undefined): string => {
  const params = new URLSearchParams(symbols === null ? {} : { symbols: symbols.join(',') })

  if (before !== undefined) {
    params.set('before', before)
  }

  const search = params.toString()

  return search === '' ? MARKET_LATEST_PATH : `${MARKET_LATEST_PATH}?${search}`
}

/**
 * The newest stored price of each symbol and the newest rate of every stored currency pair, read
 * in one request per MARKET_SYMBOLS_PER_REQUEST symbols. `'mine'` asks for every symbol the
 * member holds or watches. With `before`, the newest row older than that instant instead.
 */
const readLatestMarket = async (
  read: (path: string) => Promise<unknown>,
  symbols: readonly string[] | 'mine',
  before?: string,
): Promise<MarketRows> => {
  const distinct = symbols === 'mine' ? null : [...new Set(symbols)].sort()
  const batches =
    distinct === null || distinct.length === 0
      ? [distinct]
      : chunks(distinct, MARKET_SYMBOLS_PER_REQUEST)
  const answers = await Promise.all(batches.map((batch) => read(marketQuery(batch, before))))

  return {
    prices: answers.flatMap((answer) => rowsOf(asRecord(answer)?.['prices'])),
    fxRates: rowsOf(asRecord(answers[0])?.['fxRates']),
  }
}

export type { MarketRows }
export { MARKET_LATEST_PATH, MARKET_SYMBOLS_PER_REQUEST, readLatestMarket }
