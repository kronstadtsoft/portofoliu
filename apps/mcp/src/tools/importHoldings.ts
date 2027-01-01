import type { McpServer } from '@modelcontextprotocol/server'
import {
  HOLDING_KINDS,
  type ImportAnswer,
  type ImportLine,
  type ImportOutcome,
  type ImportProblem,
  MAX_IMPORT_ROWS,
} from '@portfolio/shared'
import { z } from 'zod'
import type { KeyedCms } from '../cms'
import { answering, WRITING } from '../shape'
import { writeTool } from './metadata'
import { importOutput } from './outputs'
import {
  currency,
  MAX_AMOUNT,
  MAX_NAME_LENGTH,
  MAX_SYMBOL_LENGTH,
  moneyAmount,
  recordId,
} from './values'

// The ledger looks up every new symbol and then saves row by row, for up to 25 seconds.
const IMPORT_TIMEOUT_MS = 40_000

const MAX_PLAN_KEY_LENGTH = 128

const PROBLEMS: Readonly<Record<ImportProblem, string>> = {
  'no-name': 'This row has neither a name nor a symbol.',
  kind: 'This kind is not one the ledger knows.',
  quantity: 'A row with a symbol needs a quantity of zero or more.',
  cost: 'The cost needs an amount of zero or more and a supported currency.',
  value: 'A row without a symbol needs manualValue, an amount and a supported currency.',
  'closed-on': 'closedOn is not a day on the calendar.',
  'debt-with-symbol': 'A liability is valued by hand, so it takes manualValue and no symbol.',
  repeated: 'Another row names the same position. Merge them into one row with the total.',
  ambiguous:
    'Two open holdings in this account match this row. Update the right one with upsert_holding.',
  symbol: 'No quote source knows this symbol. Check it, or leave it out and give manualValue.',
}

const money = z.strictObject({ amount: moneyAmount, currency })

const importRow = z.strictObject({
  name: z.string().max(MAX_NAME_LENGTH).optional().describe('Position name. Defaults to `symbol`.'),
  symbol: z
    .string()
    .max(MAX_SYMBOL_LENGTH)
    .optional()
    .describe(
      'Feed symbol with its exchange suffix, such as VOD.L. The row is then priced by the feed. ' +
        'Without it the row is valued by `manualValue`.',
    ),
  kind: z
    .enum(HOLDING_KINDS)
    .optional()
    .describe(
      'Say `liability` for a debt: it never matches an asset of the same name. Otherwise used on ' +
        'creation only, defaulting to stock with a symbol and other without.',
    ),
  quantity: z
    .number()
    .min(0)
    .max(MAX_AMOUNT)
    .optional()
    .describe('Units held in total, not the change. Required with `symbol`.'),
  costBasis: money.optional().describe('Total paid, not per unit.'),
  manualValue: money
    .optional()
    .describe('Current value, or the positive balance of a liability. Only without `symbol`.'),
})

const COST_KEPT =
  'The quantity changes and the row gives no costBasis, so the cost on record stays. Ask the member ' +
  'for the new total cost, or the gain will be wrong.'

/** One row as the assistant reports it: what would happen or did happen, and why not. */
const reported = (line: ImportLine, outcome: ImportOutcome | undefined) => {
  const { row, name, symbol, action } = line
  return {
    row,
    name,
    symbol,
    action,
    ...('holdingId' in line ? { holdingId: line.holdingId } : {}),
    ...(line.action === 'update' ? { changes: line.changes } : {}),
    ...(line.action === 'update' && line.costKept === true ? { warning: COST_KEPT } : {}),
    ...(line.action === 'problem' ? { problem: PROBLEMS[line.problem] } : {}),
    ...(line.action === 'create' && line.elsewhere.length > 0
      ? { alsoHeldAs: line.elsewhere }
      : {}),
    ...(line.action === 'create' && line.unchecked === true ? { symbolUnconfirmed: true } : {}),
    ...(outcome === undefined ? {} : { ...outcome, saved: 'holdingId' in outcome }),
  }
}

const PREVIEW_NOTE =
  'Nothing is saved yet. Show the member what would be created and changed, and every row with ' +
  'a problem. When they agree, send the same rows with this planKey.'

const NOTHING_NOTE = 'There is nothing to save.'

const noteFor = (saved: boolean, willSave: number, failures: number): string => {
  if (!saved) {
    return willSave === 0 ? NOTHING_NOTE : PREVIEW_NOTE
  }
  return failures === 0
    ? 'The rows are saved.'
    : `${failures} of ${willSave} rows were not saved. Fix them and import again: rows that are ` +
        'already saved come back as unchanged.'
}

const toReport = (answer: ImportAnswer) => {
  const outcomes = new Map((answer.outcomes ?? []).map((outcome) => [outcome.row, outcome]))
  const count = (action: ImportLine['action']): number =>
    answer.lines.filter((line) => line.action === action).length
  const failures = [...outcomes.values()].filter((outcome) => 'failure' in outcome).length
  const saved = answer.outcomes !== null
  const create = count('create')
  const update = count('update')
  return {
    saved,
    ...(saved ? {} : { planKey: answer.planKey }),
    counts: {
      create,
      update,
      unchanged: count('unchanged'),
      problem: count('problem'),
      ...(saved ? { failed: failures } : {}),
    },
    rows: answer.lines.map((line) => reported(line, outcomes.get(line.row))),
    notListed: answer.notListed,
    note: noteFor(saved, create + update, failures),
  }
}

const registerImportTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'import_holdings',
    {
      ...writeTool('Import many holdings', true),
      description:
        `Add or update up to ${MAX_IMPORT_ROWS} holdings of one account at once, for example ` +
        'from a broker statement the member shares. Call it first without `planKey`: nothing is ' +
        'saved, and each row comes back as create, update, unchanged or problem. Show that to ' +
        'the member, and call again with the same rows and the `planKey` only once they agree. ' +
        'If the ledger changed in between, the save is refused and needs a new preview. Rows ' +
        'match open holdings of that account by symbol, or by name when there is no symbol. A ' +
        '`manualValue` is dated today. ' +
        'Quantities are totals, never changes. Open holdings that no row names come back in ' +
        '`notListed` and are left as they are, so ask the member before closing one. ' +
        '`alsoHeldAs` lists the same position in other accounts. Repeating an import is safe. ' +
        'New symbols are checked with external quote providers. No trade or transfer occurs.',
      outputSchema: importOutput,
      inputSchema: z.strictObject({
        accountId: recordId
          .nullable()
          .optional()
          .describe(
            'Ledger account from list_accounts that the rows belong to. Omitted or null means ' +
              'holdings outside any account.',
          ),
        rows: z.array(importRow).min(1).max(MAX_IMPORT_ROWS).describe('One entry per position.'),
        planKey: z
          .string()
          .min(1)
          .max(MAX_PLAN_KEY_LENGTH)
          .optional()
          .describe('From the preview the member agreed to. Omit to preview.'),
      }),
    },
    (asked) =>
      answering(
        async () =>
          toReport(
            (await cms.create('/api/holdings/import', asked, IMPORT_TIMEOUT_MS)) as ImportAnswer,
          ),
        WRITING,
      ),
  )
}

export { registerImportTool }
