import type { McpServer } from '@modelcontextprotocol/server'
import {
  dayIn,
  type HistoryRow,
  type HistoryRowState,
  historyCounts,
  historyOutlooks,
  isTrade,
  LIABILITY_KIND,
  MAX_ENTRIES_PER_CALL,
  MS_PER_DAY,
  type NewEntry,
  newEntriesIn,
  type PlannedRow,
  planHistory,
  readingKey,
  TRANSACTION_TYPES,
  type TradeOutlook,
  utcDay,
} from '@portfolio/shared'
import { z } from 'zod'
import { CmsError, type KeyedCms } from '../cms'
import { listAllHoldings, listedAll } from '../docs'
import { asArray, asRecord, asText, startOfDay } from '../json'
import { readPortfolio } from '../portfolio'
import { answering, BadInput, WRITING } from '../shape'
import { writeTool } from './metadata'
import { importTransactionsOutput } from './outputs'
import { GAP_NOTES, toEntry } from './transactions'
import { currency, MAX_AMOUNT, moneyAmount, recordId } from './values'

/** What an assistant can write out in one call, and a member can look over in one answer. */
const MAX_ROWS = 200

const SAVE_TIMEOUT_MS = 20_000

const UUID_LENGTH = 36

const MAX_PLAN_KEY_LENGTH = 128

const PROBLEMS: Partial<Record<HistoryRowState, string>> = {
  'no-holding':
    'No holding has this id, or it is a debt. Look it up with list_holdings, closed ones ' +
    'included, or create it first.',
  date: 'The date has not come yet.',
  quantity: 'A buy or a sell needs a quantity above zero.',
}

const importRow = z.strictObject({
  holdingId: recordId.describe('Holding it belongs to, from list_holdings.'),
  type: z.enum(TRANSACTION_TYPES).describe('What happened.'),
  date: z.iso.date().describe('The day it happened, YYYY-MM-DD.'),
  quantity: z
    .number()
    .positive()
    .max(MAX_AMOUNT)
    .optional()
    .describe('Units bought or sold. Required for a buy or a sell, unused otherwise.'),
  amount: moneyAmount.describe(
    'The total, never negative: paid with fees for a buy, received after fees for a sell, ' +
      'received after withheld tax for income.',
  ),
  currency: currency.describe('Currency of the amount.'),
})

type SentRow = z.infer<typeof importRow>

const readRow = (row: SentRow, tomorrow: string): HistoryRow['read'] => {
  const { type, date, quantity = null, amount, currency: paidIn } = row

  if (date > tomorrow) {
    return 'date'
  }

  if (isTrade(type) && quantity === null) {
    return 'quantity'
  }

  return { type, day: date, quantity: isTrade(type) ? quantity : null, amount, currency: paidIn }
}

/** Records the entries part by part and answers with why each of the others was not. */
const record = async (
  cms: KeyedCms,
  importId: string,
  entries: readonly NewEntry[],
): Promise<ReadonlyMap<number, string>> => {
  const failures = new Map<number, string>()
  let stopped: string | null = null

  for (let from = 0; from < entries.length; from += MAX_ENTRIES_PER_CALL) {
    const part = entries.slice(from, from + MAX_ENTRIES_PER_CALL)
    const sent = part.map(({ at, holdingId, day, ...trade }) => ({
      ...trade,
      holding: holdingId,
      date: startOfDay(day),
      requestId: `${importId}:${at}`,
    }))
    let outcomes: readonly (Record<string, unknown> | null)[] = []

    if (stopped === null) {
      try {
        const answer = await cms.create(
          '/api/transactions/import',
          { entries: sent },
          SAVE_TIMEOUT_MS,
        )
        outcomes = asArray(asRecord(answer)?.['outcomes']).map(asRecord)
      } catch (error) {
        // With no part saved before it, the call failed as a whole.
        if (from === 0) {
          throw error
        }

        stopped = error instanceof CmsError ? error.detail : 'The ledger gave no answer in time.'
      }
    }

    for (const [place, { at }] of part.entries()) {
      const outcome = outcomes.find((one) => one?.['requestId'] === sent[place]?.requestId)
      const failure = asText(outcome?.['failure'])

      if (outcome === undefined || failure !== null) {
        failures.set(at, failure ?? stopped ?? 'The ledger did not say that it saved this row.')
      }
    }
  }

  return failures
}

const outlookOf = ({ holdingId, name, added, quantity, read }: TradeOutlook) => ({
  holdingId,
  name,
  newTransactions: added,
  quantityHeld: quantity,
  addsUp: read.ok,
  ...(read.ok ? {} : { note: GAP_NOTES[read.gap] }),
})

const PREVIEW_NOTE =
  'Nothing is saved yet. Tell the member how many transactions would be recorded for each ' +
  'holding, which rows have a problem, and which holdings do not add up. When they agree, send ' +
  'the same rows in the same order with this planKey.'

const NOTHING_NOTE = 'There is nothing to save: every row is already recorded or has a problem.'

const SAVED_NOTE = 'The transactions are saved. The holdings were not changed.'

const noteFor = (saved: boolean, fresh: number, failed: number): string => {
  if (fresh === 0) {
    return NOTHING_NOTE
  }

  if (!saved) {
    return PREVIEW_NOTE
  }

  return failed === 0
    ? SAVED_NOTE
    : `${failed} of ${fresh} transactions were not saved. Send the same rows with the same ` +
        'planKey to finish: rows that are already saved are not saved twice.'
}

const problemsIn = (rows: readonly PlannedRow[]) =>
  rows.flatMap(({ at, state }) => {
    const problem = PROBLEMS[state]

    return problem === undefined ? [] : [{ row: at + 1, problem }]
  })

const importRows = async (
  cms: KeyedCms,
  sent: readonly SentRow[],
  planKey: string | undefined,
): Promise<unknown> => {
  const [portfolio, recorded] = await Promise.all([
    readPortfolio(cms, listAllHoldings(cms)),
    listedAll(cms, '/api/transactions', { sort: '-date,-id' }, toEntry),
  ])
  const holdings = portfolio.holdings.rows.filter(({ kind }) => kind !== LIABILITY_KIND)
  const known = new Set(holdings.map(({ id }) => id))
  const tomorrow = utcDay(Date.now() + MS_PER_DAY)
  const listed = sent.map(
    (row, at): HistoryRow => ({
      at,
      name: '',
      symbol: String(row.holdingId),
      time: null,
      included: true,
      holdingId: known.has(row.holdingId) ? row.holdingId : null,
      read: readRow(row, tomorrow),
    }),
  )
  const reading = await readingKey(listed)

  if (planKey !== undefined && planKey.slice(UUID_LENGTH + 1) !== reading) {
    throw new BadInput(
      'planKey: nothing was saved. These rows are not the ones of that preview, or a holding ' +
        'is gone since. Call again without planKey and show the member the new preview.',
    )
  }

  const rows = planHistory(listed, recorded.rows)
  const fresh = newEntriesIn(rows)
  const outlooks = historyOutlooks(
    holdings.map((holding) => ({
      ...holding,
      manualValueAsOf: holding.manualValue?.asOf ?? null,
    })),
    portfolio,
    {
      recorded: recorded.rows,
      added: fresh,
      today: dayIn(new Date(), portfolio.settings.timeZone),
    },
  )
  const saved = planKey !== undefined && fresh.length > 0
  const failures = saved ? await record(cms, planKey.slice(0, UUID_LENGTH), fresh) : new Map()
  const problems = problemsIn(rows)

  return {
    saved,
    // The name of this preview goes into each row, so that a save sent twice stores it once.
    ...(planKey === undefined && fresh.length > 0
      ? { planKey: `${crypto.randomUUID()}.${reading}` }
      : {}),
    counts: {
      new: fresh.length,
      alreadyRecorded: historyCounts(rows).recorded,
      problem: problems.length,
      ...(saved ? { failed: failures.size } : {}),
    },
    holdings: outlooks.map(outlookOf),
    alreadyRecordedRows: rows.flatMap(({ at, state }) => (state === 'recorded' ? [at + 1] : [])),
    problems,
    ...(saved
      ? { failures: [...failures].map(([at, failure]) => ({ row: at + 1, failure })) }
      : {}),
    note: noteFor(saved, fresh.length, failures.size),
  }
}

const registerImportTransactionsTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'import_transactions',
    {
      ...writeTool('Import past transactions', false),
      description:
        `Record up to ${MAX_ROWS} past purchases, sales, dividends, interest payments and fees ` +
        'at once, for example from a broker statement the member shares. They are history that ' +
        'the holdings already include: quantities and costs do not change. For a new trade that ' +
        'should change its holding use record_transaction. Never record a trade the member only ' +
        'plans or asks for. Call it first without `planKey`: nothing is saved, and the answer ' +
        'says how many rows are new, already recorded or a problem, and whether the trades of ' +
        'each holding then add up to the quantity it has. Show that to the member, and call ' +
        'again with the same rows and the `planKey` only once they agree. List trades of one ' +
        'holding on one day in the order they happened. Split a longer history into parts, the ' +
        'oldest first: `addsUp` can stay false until the last part. Repeating an import is ' +
        'safe. Row numbers start at 1. No trade or transfer occurs.',
      outputSchema: importTransactionsOutput,
      inputSchema: z.strictObject({
        rows: z.array(importRow).min(1).max(MAX_ROWS).describe('One entry per transaction.'),
        planKey: z
          .string()
          .min(1)
          .max(MAX_PLAN_KEY_LENGTH)
          .optional()
          .describe('From the preview the member agreed to. Omit to preview.'),
      }),
    },
    ({ rows, planKey }) => answering(() => importRows(cms, rows, planKey), WRITING),
  )
}

export { registerImportTransactionsTool }
