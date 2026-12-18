import type { McpServer } from '@modelcontextprotocol/server'
import { chunks } from '@portfolio/shared'
import { z } from 'zod'
import type { KeyedCms } from '../cms'
import { type Listed, listed, listedAll, toHolding } from '../docs'
import { asFlag, asIsoDate, asText } from '../json'
import { toResearch } from '../notes'
import { answering, type Cap, limitArg, MAX_LIMIT, paged } from '../shape'
import { readTool } from './metadata'
import { rowPage } from './outputs'

const LOG_LIMIT = 25

// Kept at half the CMS [in] cap so a client's symbol filter plus the CMS member-symbol access
// filter together stay well under D1's 100-parameter statement ceiling.
const MEMBER_SYMBOL_BATCH = 25

const MAX_LOG_MESSAGE_LENGTH = 160

const MAX_SYMBOL_LENGTH = 64

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping ANSI escape sequences deliberately matches ESC
const ANSI_ESCAPE = /\u001b\[[0-9;]*[A-Za-z]/gu

const UNPRINTABLE = /[\p{Cc}\p{Cf}]/gu

const WHITESPACE_RUN = /\s+/gu

const BY_SYMBOL: Cap = {
  max: MAX_LIMIT,
  narrow: 'Ask for one `symbol`, or for failures only with `ok: false`.',
}

interface FetchAttempt {
  readonly symbol: string | null
  readonly source: string | null
  readonly ok: boolean
  readonly message: string | null
  readonly at: string | null
}

interface LogQuery {
  readonly symbol?: string | undefined
  readonly ok?: boolean | undefined
  readonly limit: number
}

const sanitizeLogMessage = (raw: string | null): string | null => {
  if (raw === null) {
    return null
  }

  const cleaned = raw
    .replaceAll(ANSI_ESCAPE, ' ')
    .replaceAll(UNPRINTABLE, ' ')
    .replaceAll(WHITESPACE_RUN, ' ')
    .trim()

  if (cleaned === '') {
    return null
  }

  return cleaned.length <= MAX_LOG_MESSAGE_LENGTH
    ? cleaned
    : `${cleaned.slice(0, MAX_LOG_MESSAGE_LENGTH - 1)}…`
}

const toAttempt = (record: Record<string, unknown>): readonly FetchAttempt[] => [
  {
    symbol: asText(record['symbol']),
    source: asText(record['source']),
    ok: asFlag(record['ok']),
    message: sanitizeLogMessage(asText(record['message'])),
    at: asIsoDate(record['at']),
  },
]

const memberSymbols = async (cms: KeyedCms): Promise<ReadonlySet<string>> => {
  const [holdings, research] = await Promise.all([
    listedAll(cms, '/api/holdings', { 'where[symbol][exists]': 'true', sort: 'id' }, toHolding),
    listedAll(
      cms,
      '/api/research',
      { 'where[quoteSymbol][exists]': 'true', sort: 'id' },
      toResearch,
    ),
  ])
  const owned = new Set<string>()

  for (const holding of holdings.rows) {
    const trimmed = holding.symbol?.trim()

    if (trimmed !== undefined && trimmed !== '') {
      owned.add(trimmed)
    }
  }

  for (const note of research.rows) {
    const trimmed = note.quoteSymbol?.trim()

    if (trimmed !== undefined && trimmed !== '') {
      owned.add(trimmed)
    }
  }

  return owned
}

const compareNewest = (left: FetchAttempt, right: FetchAttempt): number =>
  (right.at ?? '').localeCompare(left.at ?? '')

const listPriceLog = async (
  cms: KeyedCms,
  { symbol, ok, limit }: LogQuery,
): Promise<Listed<FetchAttempt>> => {
  const owned = await memberSymbols(cms)

  if (owned.size === 0) {
    return { rows: [], total: 0 }
  }

  const okFilter = ok === undefined ? {} : { 'where[ok][equals]': String(ok) }

  if (symbol !== undefined) {
    const requested = symbol.trim()

    if (!owned.has(requested)) {
      return { rows: [], total: 0 }
    }

    const page = await listed(
      cms,
      '/api/price-fetch-log',
      {
        'where[symbol][equals]': requested,
        ...okFilter,
        limit: String(limit),
        sort: '-at',
      },
      toAttempt,
    )
    const rows = page.rows.filter((row) => row.symbol !== null && owned.has(row.symbol))

    return { rows, total: rows.length === page.rows.length ? page.total : rows.length }
  }

  const batches = chunks([...owned].sort(), MEMBER_SYMBOL_BATCH)
  const pages = await Promise.all(
    batches.map((batch) =>
      listed(
        cms,
        '/api/price-fetch-log',
        {
          'where[symbol][in]': batch.join(','),
          ...okFilter,
          limit: String(limit),
          sort: '-at',
        },
        toAttempt,
      ),
    ),
  )

  const filtered = pages
    .flatMap((page) => page.rows)
    .filter((row) => row.symbol !== null && owned.has(row.symbol))
    .sort(compareNewest)
  const rawRowCount = pages.reduce((sum, page) => sum + page.rows.length, 0)
  const total =
    filtered.length === rawRowCount
      ? pages.reduce((sum, page) => sum + page.total, 0)
      : filtered.length

  return { rows: filtered.slice(0, limit), total }
}

const registerPriceLogTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'list_price_log',
    {
      ...readTool('List price fetch attempts'),
      description:
        'Read the log of price refresh attempts for symbols in this ledger’s holdings and ' +
        'research notes, newest first. Filter by exact `symbol` or `ok` and cap rows with ' +
        '`limit`. This log makes no live requests. Unchanged quotes may leave no entry. A ' +
        'delisted symbol may stop receiving updates.',
      outputSchema: rowPage,
      inputSchema: z.strictObject({
        limit: limitArg(LOG_LIMIT),
        symbol: z
          .string()
          .max(MAX_SYMBOL_LENGTH)
          .optional()
          .describe(
            'Exact symbol as stored, such as TLV.RO. Omit for all of this ledger’s symbols.',
          ),
        ok: z
          .boolean()
          .optional()
          .describe(
            'False for the attempts that failed, true for the ones that succeeded. Leave it ' +
              'out for both.',
          ),
      }),
    },
    async ({ limit, symbol, ok }) =>
      answering(async () => {
        const attempts = await listPriceLog(cms, { symbol, ok, limit })

        return paged(attempts.rows, attempts.total, limit, BY_SYMBOL)
      }),
  )
}

export { MAX_LOG_MESSAGE_LENGTH, registerPriceLogTool, sanitizeLogMessage }
