import type { McpServer } from '@modelcontextprotocol/server'
import {
  dayIn,
  type HistoryRow,
  type HistoryRowState,
  historyOutlooks,
  isIncome,
  isTrade,
  LIABILITY_KIND,
  MS_PER_DAY,
  type NewEntry,
  newEntriesIn,
  outcomesIn,
  type PlannedRow,
  planHistory,
  readingKey,
  readOutlookRates,
  saveHistory,
  TRANSACTION_TYPES,
  type TradeOutlook,
  utcDay,
} from '@portfolio/shared'
import { z } from 'zod'
import { CmsError, type KeyedCms } from '../cms'
import { listAllHoldings, listedAll } from '../docs'
import { readPortfolio } from '../portfolio'
import { answering, BadInput, WRITING } from '../shape'
import { writeTool } from './metadata'
import { importTransactionsOutput } from './outputs'
import { GAP_NOTES, toEntry, toHeld } from './transactions'
import { currency, MAX_AMOUNT, MAX_NOTE_LENGTH, moneyAmount, recordId } from './values'

/** What an assistant can write out in one call, and a member can look over in one answer. */
const MAX_ROWS = 200

const SAVE_TIMEOUT_MS = 20_000

const SERVER_FAULT = 500

const UUID_LENGTH = 36

const MAX_PLAN_KEY_LENGTH = 128

const PROBLEMS: Partial<Record<HistoryRowState, string>> = {
  'no-holding':
    'No holding has this id, or it is a debt. Look it up with list_holdings, closed ones ' +
    'included, or create it first.',
  date: 'The date has not come yet.',
  quantity: 'A buy or a sell needs a quantity above zero.',
  amount: 'A dividend, interest or a fee needs an amount above zero.',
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
  taxWithheld: moneyAmount
    .optional()
    .describe('Tax kept back from a dividend or interest, on top of the amount.'),
  notes: z.string().max(MAX_NOTE_LENGTH).optional().describe('Notes about it.'),
})

type SentRow = z.infer<typeof importRow>

const readRow = (row: SentRow, tomorrow: string): HistoryRow['read'] => {
  const { type, date, quantity = null, amount, currency: paidIn, taxWithheld, notes } = row

  if (date > tomorrow) {
    return 'date'
  }

  if (isTrade(type) && quantity === null) {
    return 'quantity'
  }

  if (!isTrade(type) && amount === 0) {
    return 'amount'
  }

  return {
    type,
    day: date,
    quantity: isTrade(type) ? quantity : null,
    amount,
    currency: paidIn,
    ...(taxWithheld === undefined ? {} : { taxWithheld }),
    ...(notes === undefined || notes === '' ? {} : { notes }),
  }
}

const NOT_REACHED = 'The ledger did not get to this row yet.'

const NOT_CONFIRMED = 'The ledger did not confirm that it saved this row.'

const record = async (
  cms: KeyedCms,
  importId: string,
  entries: readonly NewEntry[],
): Promise<ReadonlyMap<number, string>> => {
  let parts = 0
  const unsaved = await saveHistory(importId, entries, async (part) => {
    parts += 1
    try {
      return {
        outcomes: outcomesIn(
          await cms.create('/api/transactions/import', { entries: part }, SAVE_TIMEOUT_MS),
        ),
      }
    } catch (error) {
      // A refusal of the first part is one of the whole call. Without an answer nobody knows.
      if (parts === 1 && error instanceof CmsError && error.status < SERVER_FAULT) {
        throw error
      }

      return { refusal: error instanceof CmsError ? error.detail : null }
    }
  })

  return new Map(
    [...unsaved].map(([at, { asked, message }]) => [
      at,
      message ?? (asked ? NOT_CONFIRMED : NOT_REACHED),
    ]),
  )
}

const outlookOf = ({ holdingId, name, added, quantity, read }: TradeOutlook) => ({
  holdingId,
  name,
  newTransactions: added,
  quantityHeld: quantity,
  returnKnown: read.ok,
  ...(read.ok ? {} : { note: GAP_NOTES[read.gap] }),
})

const PREVIEW_NOTE =
  'Nothing is saved yet. Tell the member how many transactions would be recorded for each ' +
  'holding, which rows have a problem or are already recorded, and the note of each holding ' +
  'that has one. When they agree, send the same rows in the same order with this planKey.'

const NOTHING_NOTE = 'There is nothing to save: every row is already recorded or has a problem.'

const SAVED_NOTE =
  'The transactions are saved. The holdings were not changed. Read what they earned with ' +
  'holding_return or portfolio_return.'

const savedNote = (fresh: number, failed: number): string =>
  failed === 0
    ? SAVED_NOTE
    : `${failed} of ${fresh} transactions are not confirmed as saved. Send the same rows with ` +
      'the same planKey once more, not a new preview: no row is saved twice that way. If a ' +
      'row fails again with the same reason, correct it with the member and preview again.'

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
  const taxed = sent.findIndex(
    ({ type, taxWithheld }) => taxWithheld !== undefined && !isIncome(type),
  )

  if (taxed !== -1) {
    throw new BadInput(
      `Nothing was saved. Row ${taxed + 1}, taxWithheld: only a dividend or interest has it.`,
    )
  }

  const [everyHolding, recorded] = await Promise.all([
    listAllHoldings(cms),
    listedAll(cms, '/api/transactions', { sort: '-date,-id' }, toEntry),
  ])
  const holdings = everyHolding.rows.filter(({ kind }) => kind !== LIABILITY_KIND)
  const known = new Set(holdings.map(({ id }) => id))
  const tomorrow = utcDay(Date.now() + MS_PER_DAY)
  const listed = sent.map(
    (row, at): HistoryRow => ({
      at,
      name: '',
      symbol: String(row.holdingId),
      isin: null,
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
  const problems = problemsIn(rows)
  const answer = {
    alreadyRecordedRows: rows.flatMap(({ at, state }) => (state === 'recorded' ? [at + 1] : [])),
    problems,
  }
  const counts = {
    new: fresh.length,
    alreadyRecorded: answer.alreadyRecordedRows.length,
    problem: problems.length,
  }

  if (planKey !== undefined && fresh.length > 0) {
    const failures = await record(cms, planKey.slice(0, UUID_LENGTH), fresh)

    return {
      saved: failures.size < fresh.length,
      counts: { ...counts, failed: failures.size },
      ...answer,
      failures: [...failures].map(([at, failure]) => ({ row: at + 1, failure })),
      note: savedNote(fresh.length, failures.size),
    }
  }

  if (fresh.length === 0) {
    return { saved: false, counts, ...answer, note: NOTHING_NOTE }
  }

  const portfolio = await readPortfolio(cms, Promise.resolve(everyHolding))
  const outlooks = historyOutlooks(holdings.map(toHeld), portfolio, {
    recorded: recorded.rows,
    added: fresh,
    today: dayIn(new Date(), portfolio.settings.timeZone),
    factorOn: await readOutlookRates((path) => cms.read(path), recorded.rows, fresh),
  })

  return {
    saved: false,
    // The name of this preview goes into each row, so that a save sent twice stores it once.
    planKey: `${crypto.randomUUID()}.${reading}`,
    counts,
    holdings: outlooks.map(outlookOf),
    ...answer,
    note: PREVIEW_NOTE,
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
        'says how many rows are new, already recorded or a problem, and for each holding ' +
        'whether its return would then be known, or in `note` why not. Show that to the ' +
        'member, and call ' +
        'again with the same rows and the `planKey` only once they agree. Keep the rows in the ' +
        'order of the statement, whether it starts with the oldest or the newest. Split a longer ' +
        'history into parts, the oldest part first, and never split one day: equal trades of ' +
        'one day in two parts would count as one. Until the last part a holding can come back ' +
        'with `returnKnown` false. Repeating an import is safe. Row numbers start at 1. No trade or transfer occurs.',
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
