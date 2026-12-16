import type { McpServer } from '@modelcontextprotocol/server'
import { type CurrencyCode, type HoldingValuation, RESEARCH_STATUSES } from '@portfolio/shared'
import { z } from 'zod'
import type { KeyedCms } from '../cms'
import { type HoldingDoc, listAccounts, listHoldings } from '../docs'
import { listFxRates } from '../fx'
import { HISTORY_DAYS, ISO_DAY, netWorthHistory } from '../history'
import { listAlertEvents, listAlerts, listResearch } from '../notes'
import { readPortfolio, summarize, valuationOf } from '../portfolio'
import { answering, type Cap, limitArg, MAX_LIMIT, paged } from '../shape'
import { readTool } from './metadata'
import { registerPriceLogTool } from './priceLog'

const DEFAULT_LIMIT = 50

const HOLDING_LIMIT = 100

const EVENT_LIMIT = 20

// The handler checks dates so it can return a field-specific error and compare the two days.
const historyDate = z.string().optional().meta({ pattern: ISO_DAY.source })

const BY_ACCOUNT: Cap = { max: MAX_LIMIT }

const registerSummaryTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'portfolio_summary',
    {
      ...readTool('Portfolio summary'),
      description:
        'Summarize all open holdings in the base currency using stored prices and rates. Takes ' +
        'no arguments. `grossAssets` is everything owned, `totalLiabilities` is everything owed ' +
        'as a positive number and `netWorth` is the first minus the second. `byKind` shows each ' +
        'share of gross assets, with `sharePct` null for debt. Check `issues`, `unvaluedCount` ' +
        'and `lookupNote` for gaps. Delisted feed positions count as `delisted-unvalued`, never ' +
        'as stale. `movement` compares with a previous comparable day when available.',
      inputSchema: z.strictObject({}),
    },
    async () => answering(() => summarize(cms)),
  )
}

const registerAccountsTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'list_accounts',
    {
      ...readTool('List accounts'),
      description:
        'List ledger accounts by name, including their institution, type and currency. Set ' +
        '`includeArchived` to true for archived accounts. Use `limit` to cap rows.',
      inputSchema: z.strictObject({
        limit: limitArg(DEFAULT_LIMIT),
        includeArchived: z
          .boolean()
          .default(false)
          .describe('Include archived accounts. Defaults to false.'),
      }),
    },
    async ({ limit, includeArchived }) =>
      answering(async () => {
        const listed = await listAccounts(cms, limit, {
          ...(includeArchived ? {} : { 'where[archived][equals]': 'false' }),
        })

        return paged(listed.rows, listed.total, limit)
      }),
  )
}

const valued = (
  holding: HoldingDoc,
  valuation: HoldingValuation | undefined,
  baseCurrency: CurrencyCode,
) => ({
  ...holding,
  baseCurrency,
  value: valuation?.value ?? null,
  nativeValue: valuation?.nativeValue ?? null,
  nativeCurrency: valuation?.nativeCurrency ?? null,
  unitPrice: valuation?.unitPrice ?? null,
  pricedAt: valuation?.pricedAt ?? null,
  priceCheckedAt: valuation?.priceCheckedAt ?? null,
  priceSource: valuation?.priceSource ?? null,
  fxRate: valuation?.fxRate ?? null,
  fxBasis: valuation?.fxBasis ?? null,
  issues: valuation?.issues ?? [],
})

const registerHoldingsTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'list_holdings',
    {
      ...readTool('List holdings with valuations'),
      description:
        'List open holdings with values, currency conversion, quote dates and valuation issues. ' +
        'Filter by `accountId`, cap rows with `limit` or set `includeClosed` to true for closed ' +
        'rows without valuations. A liability is a debt recorded as a positive balance. For a ' +
        'mortgage of 60000 EUR, the native value is 60000 EUR. For price feeds, `lifecycle` ' +
        'marks a `suspended` holding valued at its last quote or a delisted holding with no ' +
        'value and a `delisted-unvalued` issue. Check `lookupNote` for failed reads.',
      inputSchema: z.strictObject({
        limit: limitArg(HOLDING_LIMIT),
        includeClosed: z
          .boolean()
          .default(false)
          .describe('Include closed positions without valuations. Defaults to false.'),
        accountId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Only positions inside this account id.'),
      }),
    },
    async ({ limit, includeClosed, accountId }) =>
      answering(async () => {
        const holdingsWhere = {
          ...(accountId === undefined ? {} : { 'where[account][equals]': String(accountId) }),
          ...(includeClosed ? {} : { 'where[closedAt][exists]': 'false' }),
        }
        const portfolio = await readPortfolio(cms, listHoldings(cms, limit, holdingsWhere))
        const valuations = valuationOf(portfolio.breakdown)
        const rows = portfolio.holdings.rows.map((holding) =>
          valued(holding, valuations.get(holding.id), portfolio.settings.baseCurrency),
        )

        return {
          ...paged(rows, portfolio.holdings.total, limit, BY_ACCOUNT),
          lookupNote: portfolio.lookupNote,
        }
      }),
  )
}

const registerFxRatesTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'list_fx_rates',
    {
      ...readTool('List the exchange rates in use'),
      description:
        'Read stored exchange rates against the base currency and check their age. One unit of ' +
        'base equals `rate` units of quote. By default `inPlayOnly` limits results to portfolio ' +
        'currencies. `missingQuotes` lists missing rates and `lookupNote` flags failed lookups. ' +
        'No live request is made.',
      inputSchema: z.strictObject({
        inPlayOnly: z
          .boolean()
          .default(true)
          .describe(
            'Defaults to true. False shows recent shared rates, which may be truncated, and leaves missingQuotes empty. These rates do not establish ownership.',
          ),
      }),
    },
    async ({ inPlayOnly }) => answering(() => listFxRates(cms, inPlayOnly)),
  )
}

const registerHistoryTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'net_worth_history',
    {
      ...readTool('Net worth over time'),
      description:
        'Read daily net worth (gross assets less liabilities), newest first, from `from` ' +
        'through `to` inclusive. The current UTC day can change. Days in other base currencies ' +
        'are excluded and counted. `limit` caps rows. Check `coveredFrom` and `coveredTo` for ' +
        'the range returned.',
      inputSchema: z.strictObject({
        from: historyDate.describe(
          `First inclusive UTC day. Use an ISO date or timestamp with offset. Defaults to a ${HISTORY_DAYS}-day window ending on to.`,
        ),
        to: historyDate.describe(
          'Last inclusive UTC day. Use an ISO date or timestamp with offset, on or after from. Defaults to today.',
        ),
        limit: limitArg(MAX_LIMIT),
      }),
    },
    async ({ from, to, limit }) => answering(() => netWorthHistory(cms, { from, to, limit })),
  )
}

const registerResearchTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'list_research',
    {
      ...readTool('List research notes'),
      description:
        'List research summaries by company with stored estimates, scenarios and buy zones. ' +
        'Filter by `status` and cap rows with `limit`. Full thesis, bull and bear text are not ' +
        'available through this server. Estimates are user records, not advice.',
      inputSchema: z.strictObject({
        limit: limitArg(DEFAULT_LIMIT),
        status: z
          .enum(RESEARCH_STATUSES)
          .optional()
          .describe('Only notes with the selected status. Omit for all statuses.'),
      }),
    },
    async ({ limit, status }) =>
      answering(async () => {
        const listed = await listResearch(cms, limit, status ?? null)

        return paged(listed.rows, listed.total, limit)
      }),
  )
}

const registerAlertsTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'list_alerts',
    {
      ...readTool('List alerts and recent alert events'),
      description:
        'List price rules and recent events separately. `limit` caps rules and `eventLimit` ' +
        'caps events. Event messages preserve what happened even if a rule was later changed or ' +
        'deactivated.',
      inputSchema: z.strictObject({
        limit: limitArg(DEFAULT_LIMIT),
        eventLimit: z
          .number()
          .int()
          .min(0)
          .max(MAX_LIMIT)
          .default(EVENT_LIMIT)
          .describe(`How many recent events to include. Defaults to ${EVENT_LIMIT}, 0 for none.`),
      }),
    },
    async ({ limit, eventLimit }) =>
      answering(async () => {
        const [alerts, events] = await Promise.all([
          listAlerts(cms, limit),
          eventLimit === 0
            ? Promise.resolve({ rows: [], total: 0 })
            : listAlertEvents(cms, eventLimit),
        ])

        return {
          alerts: paged(alerts.rows, alerts.total, limit),
          recentEvents: paged(events.rows, events.total, eventLimit),
        }
      }),
  )
}

const registerReadTools = (server: McpServer, cms: KeyedCms): void => {
  registerSummaryTool(server, cms)
  registerHistoryTool(server, cms)
  registerAccountsTool(server, cms)
  registerHoldingsTool(server, cms)
  registerFxRatesTool(server, cms)
  registerPriceLogTool(server, cms)
  registerResearchTool(server, cms)
  registerAlertsTool(server, cms)
}

export { registerReadTools }
