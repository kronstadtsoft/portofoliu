import type { McpServer } from '@modelcontextprotocol/server'
import {
  ACCOUNT_TYPES,
  ALERT_RULES,
  addShares,
  DEFAULT_ALERT_COOLDOWN_HOURS,
  type ExposureShares,
  HOLDING_KINDS,
  HOLDING_LIFECYCLES,
  MIN_ALERT_COOLDOWN_HOURS,
  SECTOR_KEYS,
  VALUATION_SOURCES,
} from '@portfolio/shared'
import { z } from 'zod'
import type { KeyedCms } from '../cms'
import { toAccount, toHolding } from '../docs'
import { asNumber } from '../json'
import { toAlert } from '../notes'
import { answering, WRITING } from '../shape'
import { registerCalendarWriteTool } from './calendar'
import { registerImportTool } from './importHoldings'
import { registerImportTransactionsTool } from './importTransactions'
import { writeTool } from './metadata'
import { writeOutput } from './outputs'
import { registerResearchWriteTool } from './research'
import { registerResearchLogTools } from './researchLog'
import { registerTargetsTool } from './targets'
import { registerRecordTool } from './transactions'
import {
  currency,
  isoDate,
  MAX_AMOUNT,
  MAX_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_SYMBOL_LENGTH,
  money,
  recordId,
} from './values'
import { type Extra, requestIdArg, write } from './writing'

const MIN_UNIT_MULTIPLIER = 0.000_001

const MAX_ALERT_COOLDOWN_HOURS = 8760

const MAX_SHARES = 250

const sharesArg = <Key extends z.ZodType<string>>(key: Key) =>
  z
    .array(
      z.strictObject({
        key,
        pct: z.number().positive().max(100).describe('Percent of the holding.'),
      }),
    )
    .max(MAX_SHARES)
    .nullable()
    .optional()

/** Rows that name the same place are parts of it, as when a list splits a sector in two. */
const sharesOf = (
  rows: readonly { readonly key: string; readonly pct: number }[] | null | undefined,
): ExposureShares | null | undefined => {
  if (rows === null || rows === undefined) {
    return rows
  }
  const shares: Record<string, number> = {}
  for (const { key, pct } of rows) {
    shares[key] = addShares(shares[key], pct)
  }
  return shares
}

const archiveNote = (closed: number): string =>
  `Archiving closed ${closed} open holding${closed === 1 ? '' : 's'} in this account, each ` +
  'removed from current totals, including any debt. They are ' +
  'kept for history, and unarchiving the account does not reopen them.'

const archiveOutcome: Extra = (doc) => {
  const closed = asNumber(doc?.['closedHoldings'])

  if (closed === null) {
    return {}
  }

  if (closed === 0) {
    return { closedHoldings: 0 }
  }

  return { closedHoldings: closed, note: archiveNote(closed) }
}

const registerHoldingTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'upsert_holding',
    {
      ...writeTool('Create or update a holding', true),
      description:
        'Create or update one holding, including a debt. No trade or transfer occurs. ' +
        'Omit `id` to create with `name`, pass it to update. Find the id with list_holdings ' +
        '`query`. For a relative change such as "bought 12 more", pass the quantity you read ' +
        'as `expectedQuantity` with the new total, so a change made meanwhile is not lost. Switching `valuation` clears the ' +
        'unused field. Quantity and history survive the switch. New or changed feed symbols ' +
        'may be checked with external quote providers. No amount on a holding may be negative. ' +
        'An archived account holds no open positions and cannot be assigned with `accountId`. ' +
        'There, `closedAt` may not be cleared. For a feed position, {"id": 12, "lifecycle": ' +
        '"delisted"} excludes its quote as delisted-unvalued. To record a final zero value, ' +
        'use {"id": 12, "valuation": "manual", "manualValue": {"amount": 0, "currency": "EUR"}}.',
      outputSchema: writeOutput,
      inputSchema: z.strictObject({
        id: recordId.optional().describe('Holding to update. Omit to create.'),
        requestId: requestIdArg,
        name: z
          .string()
          .min(1)
          .max(MAX_NAME_LENGTH)
          .optional()
          .describe('Position name. Required on creation.'),
        accountId: recordId
          .nullable()
          .optional()
          .describe('Ledger account from list_accounts. Null detaches the holding.'),
        kind: z
          .enum(HOLDING_KINDS)
          .optional()
          .describe(
            'Defaults to stock on creation. Everything but `liability` is an asset. `liability` is ' +
              'money owed, valued by hand, its outstanding balance recorded as a positive ' +
              'manualValue and subtracted from net worth: `{"name": "Mortgage", "kind": ' +
              '"liability", "valuation": "manual", "manualValue": {"amount": 60000, "currency": ' +
              '"EUR"}}`. `valuation: price-feed` on kind liability is refused.',
          ),
        valuation: z
          .enum(VALUATION_SOURCES)
          .optional()
          .describe(
            'Defaults to manual on creation. Passing valuation is the mode switch, ' +
              'and the field the new mode does not use is cleared by the same write. To a feed: ' +
              '`{"id": 12, "valuation": "price-feed", "symbol": "VOD.L"}`. Back to a hand ' +
              'figure: `{"id": 12, "valuation": "manual", "manualValue": {"amount": 140000, ' +
              '"currency": "EUR"}}`. A new `manualValue` amount with price-feed, or a new ' +
              '`symbol` with manual, is a contradiction and is refused. price-feed is refused ' +
              'on kind liability.',
          ),
        symbol: z
          .string()
          .max(MAX_SYMBOL_LENGTH)
          .nullable()
          .optional()
          .describe(
            'Required for price-feed. New or changed symbols such as VOD.L are checked externally ' +
              'unless delisted. Unknown symbols are refused. An outage can leave a symbol unverified. ' +
              'If omitted it is left unchanged unless switching to manual, which clears it. Otherwise null clears it.',
          ),
        lifecycle: z
          .enum(HOLDING_LIFECYCLES)
          .optional()
          .describe(
            'Lifecycle on the ledger. On creation it defaults to ' +
              'active. Suspended keeps the last quote valuing the position and adds a ' +
              '`suspended` issue. Delisted stops the stored quote counting toward net worth. ' +
              'Set it only on what the member tells you, never from how a fetch behaved. A ' +
              'source being down is not a delisting. `active` plus a stale price already says ' +
              'the state is not known.',
          ),
        quantity: z
          .number()
          .min(0)
          .max(MAX_AMOUNT)
          .optional()
          .describe('Units held, the new total. Defaults to 1 on creation.'),
        expectedQuantity: z
          .number()
          .min(0)
          .max(MAX_AMOUNT)
          .optional()
          .describe(
            'Only on update: the quantity the holding had when you read it. The write is ' +
              'refused, and nothing saved, if it holds anything else by now.',
          ),
        unitMultiplier: z
          .number()
          .min(MIN_UNIT_MULTIPLIER)
          .optional()
          .describe(
            'Defaults to 1 on creation. Feed value is price x quantity x unitMultiplier. Use for a ' +
              'different unit than the quantity is held in.',
          ),
        costBasis: money.optional().describe('What was paid.'),
        manualValue: money
          .nullable()
          .optional()
          .describe(
            'The figure kept by hand. Required by valuation manual, and on a liability it is ' +
              'the positive balance still owed. Never negative. When the member gives a current ' +
              'figure, set asOf to today. A manual holding is valued by this amount whatever its ' +
              'lifecycle says. Omitted, it is left alone. Setting it to null clears it when ' +
              'switching to price-feed.',
          ),
        closedAt: isoDate
          .nullable()
          .optional()
          .describe(
            'ISO 8601 date or timestamp with time zone. Set to close the position. It stays for history ' +
              'and leaves the current totals. Null reopens it.',
          ),
        sectors: sharesArg(z.enum(SECTOR_KEYS).describe('Sector name.')).describe(
          'For a stock, ETF or fund: percent of it in each sector, such as [{"key": "technology", ' +
            '"pct": 25.3}], or one row of 100 for one company. Take it from the fund or the ' +
            'member, never from memory. Leave out what is not known. Replaces the stored list. ' +
            'Null clears it.',
        ),
        countries: sharesArg(
          z
            .string()
            .regex(/^[A-Z]{2}$/u)
            .describe('Two-letter ISO country code.'),
        ).describe('The same by country, such as [{"key": "US", "pct": 62.1}].'),
        notes: z.string().max(MAX_NOTE_LENGTH).optional().describe('Notes about this holding.'),
      }),
    },
    ({ id, requestId, expectedQuantity, accountId, sectors, countries, ...rest }) => {
      const symbol = typeof rest.symbol === 'string' ? rest.symbol.trim() : rest.symbol

      return answering(
        () =>
          write(cms, {
            slug: 'holdings',
            id,
            fields: {
              ...rest,
              symbol,
              account: accountId,
              sectors: sharesOf(sectors),
              countries: sharesOf(countries),
            },
            read: toHolding,
            requestId,
            expectedQuantity,
            checkedSymbol: symbol,
          }),
        WRITING,
      )
    },
  )
}

const registerAccountTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'upsert_account',
    {
      ...writeTool('Create or update an account', false),
      description:
        'Create or update a ledger account. Omit `id` to create with `name` and `currency`, ' +
        'pass it to update. This leaves real bank and brokerage accounts untouched. ' +
        'Setting `archived` to true closes every open holding in this account and removes ' +
        'both assets and debts from current totals. `closedHoldings` reports the count. ' +
        'Unarchiving does not reopen anything. While archived, no holding may be attached to it.',
      outputSchema: writeOutput,
      inputSchema: z.strictObject({
        id: recordId.optional().describe('Ledger account to update. Omit to create.'),
        requestId: requestIdArg,
        name: z
          .string()
          .min(1)
          .max(MAX_NAME_LENGTH)
          .optional()
          .describe('Account label. Required on creation.'),
        type: z
          .enum(ACCOUNT_TYPES)
          .optional()
          .describe('Account type. Defaults to broker on creation.'),
        institution: z
          .string()
          .max(MAX_NAME_LENGTH)
          .nullable()
          .optional()
          .describe('Institution name. Null clears it.'),
        currency: currency.optional().describe('Account currency code. Required on creation.'),
        archived: z
          .boolean()
          .optional()
          .describe('Archive or unarchive. Defaults to false on creation.'),
        notes: z
          .string()
          .max(MAX_NOTE_LENGTH)
          .optional()
          .describe('Notes about this ledger account.'),
      }),
    },
    async ({ id, requestId, ...rest }) =>
      answering(
        () =>
          write(cms, {
            slug: 'accounts',
            id,
            fields: rest,
            read: toAccount,
            extra: archiveOutcome,
            requestId,
          }),
        WRITING,
      ),
  )
}

const registerAlertTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'manage_alert',
    {
      ...writeTool('Create or update a price alert', false),
      description:
        'Create or update one price alert. Omit `id` to create, pass it to update. ' +
        'The saved rule must have exactly one of `researchId` or `holdingId`. ' +
        '`enters-buy-zone` needs a research note with a zone and takes no threshold or currency. ' +
        '`crosses-above` and `crosses-below` require a positive threshold and currency. ' +
        '`day-move-exceeds-pct` takes a positive threshold without currency. ' +
        'Set `active` to false to pause or true to resume. Active rules can email the account ' +
        'owner when triggered, subject to `cooldownHours`. No trade occurs.',
      outputSchema: writeOutput,
      inputSchema: z.strictObject({
        id: recordId.optional().describe('Alert to update. Omit to create.'),
        requestId: requestIdArg,
        researchId: recordId
          .nullable()
          .optional()
          .describe('Research note to watch. Set to null when switching to a holding.'),
        holdingId: recordId
          .nullable()
          .optional()
          .describe('Holding to watch. Set to null when switching to a research note.'),
        rule: z
          .enum(ALERT_RULES)
          .optional()
          .describe('Trigger condition. Defaults to enters-buy-zone on creation.'),
        threshold: z
          .number()
          .positive()
          .max(MAX_AMOUNT)
          .nullable()
          .optional()
          .describe(
            'The price to cross, or the percentage move from the previous close. Greater ' +
              'than zero. Required by every rule but enters-buy-zone, which reads the zone on ' +
              'the note instead. Use null to clear a previous threshold.',
          ),
        currency: currency
          .nullable()
          .optional()
          .describe(
            'The currency the threshold is quoted in. Required by the two crossing rules; ' +
              'use null to clear it for enters-buy-zone or day-move-exceeds-pct.',
          ),
        active: z
          .boolean()
          .optional()
          .describe('Whether the rule is evaluated. Defaults to true on creation.'),
        cooldownHours: z
          .number()
          .int()
          .min(MIN_ALERT_COOLDOWN_HOURS)
          .max(MAX_ALERT_COOLDOWN_HOURS)
          .optional()
          .describe(
            'Whole hours to wait after a trigger. On creation this defaults to ' +
              `${DEFAULT_ALERT_COOLDOWN_HOURS} (one week) and sets how often the member can ` +
              'be emailed about this alert.',
          ),
      }),
    },
    async ({ id, requestId, researchId, holdingId, ...rest }) =>
      answering(
        () =>
          write(cms, {
            slug: 'alerts',
            id,
            fields: { ...rest, research: researchId, holding: holdingId },
            read: toAlert,
            requestId,
          }),
        WRITING,
      ),
  )
}

const registerWriteTools = (server: McpServer, cms: KeyedCms): void => {
  registerHoldingTool(server, cms)
  registerImportTool(server, cms)
  registerRecordTool(server, cms)
  registerImportTransactionsTool(server, cms)
  registerAccountTool(server, cms)
  registerResearchWriteTool(server, cms)
  registerResearchLogTools(server, cms)
  registerAlertTool(server, cms)
  registerCalendarWriteTool(server, cms)
  registerTargetsTool(server, cms)
}

export { registerWriteTools }
