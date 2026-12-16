import type { McpServer } from '@modelcontextprotocol/server'
import {
  ACCOUNT_TYPES,
  ALERT_RULES,
  CURRENCY_CODES,
  DEFAULT_ALERT_COOLDOWN_HOURS,
  HOLDING_KINDS,
  HOLDING_LIFECYCLES,
  MIN_ALERT_COOLDOWN_HOURS,
  RESEARCH_STATUSES,
  VALUATION_METHODS,
  VALUATION_SOURCES,
} from '@portfolio/shared'
import { z } from 'zod'
import type { KeyedCms } from '../cms'
import { toAccount, toHolding } from '../docs'
import { asNumber, writtenDoc } from '../json'
import { toAlert, toResearch } from '../notes'
import { answering } from '../shape'
import { writeTool } from './metadata'

type Fields = Record<string, unknown>

type Reader<T> = (record: Record<string, unknown>) => readonly T[]

type Extra = (doc: Record<string, unknown> | null) => Record<string, unknown>

const MIN_UNIT_MULTIPLIER = 0.000_001

const MAX_NAME_LENGTH = 200

const MAX_SYMBOL_LENGTH = 24

const MAX_DESCRIPTION_LENGTH = 2000

const MAX_REASON_LENGTH = 500

const MAX_NOTE_LENGTH = 4000

const MAX_SCENARIO_NAME_LENGTH = 100

const MAX_SCENARIOS = 6

const MAX_ALERT_COOLDOWN_HOURS = 8760

const recordId = z.number().int().positive()

const NOTHING_EXTRA: Extra = () => ({})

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

const currency = z.enum(CURRENCY_CODES).describe('ISO-4217 code, e.g. EUR, USD, RON.')

const isoDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })])

const asOf = isoDate
  .optional()
  .describe('Valuation date or timestamp with time zone in ISO 8601 format.')

const money = z.strictObject({
  amount: z.number().min(0).describe('Total amount in the selected currency, zero or greater.'),
  currency,
  asOf,
})

const perShare = z.strictObject({
  valuePerShare: z.number().describe('Your estimate for one share.'),
  currency,
  asOf,
  method: z.enum(VALUATION_METHODS).optional().describe('Method used for the estimate.'),
  notes: z.string().max(MAX_NOTE_LENGTH).optional().describe('Assumptions behind the estimate.'),
})

const defined = (fields: Fields): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))

const write = async <T>(
  cms: KeyedCms,
  slug: string,
  id: number | undefined,
  fields: Fields,
  read: Reader<T>,
  extra: Extra = NOTHING_EXTRA,
): Promise<unknown> => {
  const body = defined(fields)
  const answer =
    id === undefined
      ? await cms.create(`/api/${slug}`, body)
      : await cms.update(`/api/${slug}/${id}`, body)
  const doc = writtenDoc(answer)
  const mapped = doc === null ? [] : read(doc)

  return {
    saved: true,
    operation: id === undefined ? 'created' : 'updated',
    collection: slug,
    doc: mapped[0] ?? null,
    ...extra(doc),
  }
}

const registerHoldingTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'upsert_holding',
    {
      ...writeTool('Create or update a holding', true),
      description:
        'Create or update one ledger position, including a debt. No trade or transfer occurs. ' +
        'Omit `id` to create with `name`, pass it to update. Switching `valuation` clears the ' +
        'unused field. Quantity and history survive the switch. New or changed feed symbols ' +
        'may be checked with external quote providers. No amount on a holding may be negative. ' +
        'An archived account holds no open positions and cannot be assigned with `accountId`. ' +
        'There, `closedAt` may not be cleared. For a feed position, {"id": 12, "lifecycle": ' +
        '"delisted"} excludes its quote as delisted-unvalued. To record a final zero value, ' +
        'use {"id": 12, "valuation": "manual", "manualValue": {"amount": 0, "currency": "EUR"}}.',
      inputSchema: z.strictObject({
        id: recordId.optional().describe('Holding to update. Omit to create.'),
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
        quantity: z.number().min(0).optional().describe('Units held. Defaults to 1 on creation.'),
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
              'the positive balance still owed. Never negative. A manual holding is valued by ' +
              'this amount whatever its lifecycle says. Omitted, it is left alone. Setting it to null clears ' +
              'it when switching to price-feed.',
          ),
        closedAt: isoDate
          .nullable()
          .optional()
          .describe(
            'ISO 8601 date or timestamp with time zone. Set to close the position. It stays for history ' +
              'and leaves the current totals. Null reopens it.',
          ),
        notes: z.string().max(MAX_NOTE_LENGTH).optional().describe('Notes about this holding.'),
      }),
    },
    async ({ id, accountId, ...rest }) =>
      answering(() => write(cms, 'holdings', id, { ...rest, account: accountId }, toHolding)),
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
      inputSchema: z.strictObject({
        id: recordId.optional().describe('Ledger account to update. Omit to create.'),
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
    async ({ id, ...rest }) =>
      answering(() => write(cms, 'accounts', id, rest, toAccount, archiveOutcome)),
  )
}

const registerResearchTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'record_research_note',
    {
      ...writeTool('Create or update a research note', false),
      description:
        'Create or update a research note using the user’s own estimates. Omit `id` to create ' +
        'with `company`, pass it to update. A `quoteSymbol` enables scheduled price checks. ' +
        'A `buyZone` needs a currency and its low edge cannot exceed its high edge. ' +
        'A valuation change can mark the zone stale. Setting `status` to passed retains the note. ' +
        'This records research only and makes no recommendation.',
      inputSchema: z.strictObject({
        id: recordId.optional().describe('Research note to update. Omit to create.'),
        company: z
          .string()
          .min(1)
          .max(MAX_NAME_LENGTH)
          .optional()
          .describe('Company name. Required on creation.'),
        ticker: z
          .string()
          .max(MAX_SYMBOL_LENGTH)
          .nullable()
          .optional()
          .describe('Display ticker. Null clears it.'),
        quoteSymbol: z
          .string()
          .max(MAX_SYMBOL_LENGTH)
          .nullable()
          .optional()
          .describe('Symbol for pricing and alerts. Null clears it.'),
        status: z
          .enum(RESEARCH_STATUSES)
          .optional()
          .describe('Research status. Defaults to watchlist on creation.'),
        description: z
          .string()
          .max(MAX_DESCRIPTION_LENGTH)
          .optional()
          .describe('Short company description.'),
        revisionReason: z
          .string()
          .max(MAX_REASON_LENGTH)
          .optional()
          .describe('Reason for changing the valuation.'),
        intrinsicValue: perShare.optional().describe('Your per-share valuation and its basis.'),
        buyZone: z
          .strictObject({
            low: z.number().nullable().optional().describe('Lower price bound. Null clears it.'),
            high: z.number().nullable().optional().describe('Upper price bound. Null clears it.'),
            currency,
            rationaleNote: z
              .string()
              .max(MAX_NOTE_LENGTH)
              .optional()
              .describe('Reason for this range.'),
          })
          .optional()
          .describe('User-defined price range for the note.'),
        scenarios: z
          .array(
            z.strictObject({
              name: z.string().min(1).max(MAX_SCENARIO_NAME_LENGTH).describe('Scenario label.'),
              valuePerShare: z
                .number()
                .optional()
                .describe('Estimated amount per share for this scenario.'),
              probabilityPct: z
                .number()
                .min(0)
                .max(100)
                .optional()
                .describe('Scenario probability in percent.'),
              note: z
                .string()
                .max(MAX_NOTE_LENGTH)
                .optional()
                .describe('Assumptions for this scenario.'),
            }),
          )
          .max(MAX_SCENARIOS)
          .optional()
          .describe('Replace the scenario list. An empty list clears it.'),
      }),
    },
    async ({ id, ...rest }) => answering(() => write(cms, 'research', id, rest, toResearch)),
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
      inputSchema: z.strictObject({
        id: recordId.optional().describe('Alert to update. Omit to create.'),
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
    async ({ id, researchId, holdingId, ...rest }) =>
      answering(() =>
        write(cms, 'alerts', id, { ...rest, research: researchId, holding: holdingId }, toAlert),
      ),
  )
}

const registerWriteTools = (server: McpServer, cms: KeyedCms): void => {
  registerHoldingTool(server, cms)
  registerAccountTool(server, cms)
  registerResearchTool(server, cms)
  registerAlertTool(server, cms)
}

export { registerWriteTools }
