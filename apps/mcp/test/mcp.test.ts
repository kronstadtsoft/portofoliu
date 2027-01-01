import {
  ACCOUNT_TYPES,
  ALERT_RULES,
  CURRENCY_CODES,
  HOLDING_KINDS,
  HOLDING_LIFECYCLES,
  MCP_ORIGIN,
  RESEARCH_STATUSES,
  VALUATION_METHODS,
  VALUATION_SOURCES,
} from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { mcpHandler } from '../src/server'
import { executionContext } from './fakes/bindings'
import { fakeCms, page } from './fakes/cms'
import { KEY } from './fakes/server'

const envFor = (): Env => ({ CMS: fakeCms(() => page([])).fetcher }) as unknown as Env

const rpc = (path: string, props: Record<string, unknown>): Promise<Response> =>
  mcpHandler.fetch(
    new Request(`${MCP_ORIGIN}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'tools/list',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    }),
    envFor(),
    executionContext(props),
  )

interface Schema {
  properties?: Record<string, Schema>
  items?: Schema
  anyOf?: Schema[]
  description?: string
  type?: string
  required?: string[]
  additionalProperties?: boolean
  default?: unknown
  enum?: string[]
}

interface Tool {
  name: string
  title: string
  description: string
  annotations: Record<string, unknown>
  inputSchema: Schema
  outputSchema?: Schema
}

const inventory = async (scope: string): Promise<Tool[]> => {
  const response = await rpc('/mcp', { key: KEY, keyId: 1, scope })
  const body = await response.json<{ result: { tools: Tool[] } }>()
  return body.result.tools
}

const alphabetical = (a: string, b: string): number => a.localeCompare(b)

const reads = {
  portfolio_summary: [],
  net_worth_history: ['from', 'to', 'limit'],
  net_worth_change: ['period'],
  list_accounts: ['limit', 'cursor', 'includeArchived'],
  list_holdings: ['query', 'kind', 'accountId', 'includeClosed', 'limit', 'cursor'],
  list_transactions: ['holdingId', 'type', 'from', 'to', 'limit', 'cursor'],
  holding_return: ['holdingId'],
  portfolio_return: ['accountId'],
  portfolio_exposure: [],
  dividends_to_record: [],
  expected_income: [],
  list_fx_rates: ['inPlayOnly'],
  list_price_log: ['limit', 'symbol', 'ok'],
  list_research: ['limit', 'cursor', 'status'],
  get_research_note: ['id'],
  get_methodology: [],
  list_calendar: ['from', 'to', 'type', 'includeDone', 'limit', 'cursor'],
  list_alerts: ['limit', 'eventLimit'],
}

const all: Record<string, string[]> = {
  ...reads,
  import_holdings: ['accountId', 'rows', 'planKey'],
  import_transactions: ['rows', 'planKey'],
  upsert_holding: [
    'id',
    'requestId',
    'expectedQuantity',
    'name',
    'accountId',
    'kind',
    'valuation',
    'symbol',
    'lifecycle',
    'quantity',
    'unitMultiplier',
    'costBasis',
    'manualValue',
    'closedAt',
    'sectors',
    'countries',
    'notes',
  ],
  record_transaction: [
    'id',
    'requestId',
    'holdingId',
    'type',
    'date',
    'quantity',
    'amount',
    'currency',
    'taxWithheld',
    'changesHolding',
    'notes',
  ],
  upsert_account: [
    'id',
    'requestId',
    'name',
    'type',
    'institution',
    'currency',
    'archived',
    'notes',
  ],
  record_research_note: [
    'id',
    'requestId',
    'company',
    'ticker',
    'quoteSymbol',
    'status',
    'description',
    'thesis',
    'bullCase',
    'bearCase',
    'revisionReason',
    'intrinsicValue',
    'buyZone',
    'scenarios',
  ],
  log_research_update: ['id', 'note', 'date', 'priceAtUpdate'],
  answer_checklist: ['id', 'items'],
  set_allocation_targets: ['targets'],
  upsert_calendar_event: [
    'id',
    'requestId',
    'title',
    'date',
    'type',
    'holdingId',
    'researchId',
    'notes',
    'done',
    'repeats',
  ],
  manage_alert: [
    'id',
    'requestId',
    'researchId',
    'holdingId',
    'rule',
    'threshold',
    'currency',
    'active',
    'cooldownHours',
  ],
  delete_alert: ['id', 'confirm'],
}

const REQUIRED: Record<string, string[]> = {
  get_research_note: ['id'],
  holding_return: ['holdingId'],
  log_research_update: ['id', 'note', 'date'],
  answer_checklist: ['id', 'items'],
  import_holdings: ['rows'],
  import_transactions: ['rows'],
  set_allocation_targets: ['targets'],
  delete_alert: ['id'],
}

describe('the MCP route', () => {
  it('advertises the complete inventory for the granted scope only', async () => {
    const read = await inventory('read')
    const write = await inventory('read-write')
    expect(read.map((tool) => tool.name).sort(alphabetical)).toEqual(
      Object.keys(reads).sort(alphabetical),
    )
    expect(write.map((tool) => tool.name).sort(alphabetical)).toEqual(
      Object.keys(all).sort(alphabetical),
    )
    expect(write.filter((tool) => Object.hasOwn(reads, tool.name))).toEqual(read)
    const noGrant = await rpc('/mcp', { key: KEY, keyId: 1, scope: 'unknown' })
    expect(await noGrant.json()).toMatchObject({ error: { code: -32_601 } })
  })

  it('publishes all five annotations and closed, documented input schemas on the wire', async () => {
    const checkFields = (schema: Schema, path: string): void => {
      if (schema.type === 'object') {
        expect(schema.additionalProperties, path).toBe(false)
        for (const [name, field] of Object.entries(schema.properties ?? {})) {
          expect(field.description, `${path}.${name}`).toBeTruthy()
          checkFields(field, `${path}.${name}`)
        }
      }
      for (const child of schema.anyOf ?? []) {
        checkFields(child, path)
      }
      if (schema.items) {
        checkFields(schema.items, path)
      }
    }

    for (const tool of await inventory('read-write')) {
      const readOnly = Object.hasOwn(reads, tool.name)
      expect(tool.name).toMatch(/^[a-z_]{1,64}$/)
      expect(tool.title).toBeTruthy()
      expect(tool.description).toBeTruthy()
      expect(tool.annotations, tool.name).toEqual({
        title: tool.title,
        readOnlyHint: readOnly,
        destructiveHint: !readOnly,
        idempotentHint: readOnly || tool.name === 'delete_alert',
        openWorldHint: ['upsert_holding', 'import_holdings', 'record_research_note'].includes(
          tool.name,
        ),
      })
      expect(JSON.stringify(tool)).not.toMatch(
        /\b(payload|cms|d1|r2|worker|password|credential|secret|shell|passport|ssn)\b|[\u2013\u2014]/i,
      )
      const schema = tool.inputSchema
      expect(Object.keys(schema.properties ?? {}).sort(alphabetical), tool.name).toEqual(
        [...(all[tool.name] ?? [])].sort(alphabetical),
      )
      expect(schema.required ?? [], tool.name).toEqual(REQUIRED[tool.name] ?? [])
      expect(tool.outputSchema?.type, tool.name).toBe('object')
      checkFields(schema, tool.name)
    }
  })

  it('publishes the shared enums and only applies defaults that are safe on updates', async () => {
    const schemas = Object.fromEntries(
      (await inventory('read-write')).map((tool) => [tool.name, tool.inputSchema.properties ?? {}]),
    )
    const defaults = Object.fromEntries(
      Object.entries(schemas).map(([name, fields]) => [
        name,
        Object.fromEntries(
          Object.entries(fields)
            .filter(([, field]) => 'default' in field)
            .map(([key, field]) => [key, field.default]),
        ),
      ]),
    )
    expect(defaults).toEqual({
      portfolio_summary: {},
      net_worth_history: { limit: 300 },
      net_worth_change: { period: '7d' },
      list_accounts: { limit: 50, includeArchived: false },
      list_holdings: { limit: 25, includeClosed: false },
      list_transactions: { limit: 50 },
      holding_return: {},
      portfolio_return: {},
      portfolio_exposure: {},
      dividends_to_record: {},
      expected_income: {},
      record_transaction: {},
      list_fx_rates: { inPlayOnly: true },
      list_price_log: { limit: 25 },
      list_research: { limit: 50 },
      get_research_note: {},
      get_methodology: {},
      list_calendar: { limit: 25, includeDone: false },
      list_alerts: { limit: 50, eventLimit: 20 },
      upsert_holding: {},
      import_holdings: {},
      import_transactions: {},
      upsert_account: {},
      record_research_note: {},
      log_research_update: {},
      answer_checklist: {},
      upsert_calendar_event: {},
      set_allocation_targets: {},
      manage_alert: {},
      delete_alert: { confirm: false },
    })
    expect(schemas['net_worth_history']).toMatchObject({
      from: { pattern: expect.any(String) },
      to: { pattern: expect.any(String) },
      limit: { minimum: 1, maximum: 300 },
    })
    expect(schemas['upsert_holding']).toMatchObject({
      kind: { enum: HOLDING_KINDS },
      lifecycle: { enum: HOLDING_LIFECYCLES },
      valuation: { enum: VALUATION_SOURCES },
      costBasis: {
        required: ['amount', 'currency'],
        properties: { amount: { minimum: 0 }, currency: { enum: CURRENCY_CODES } },
      },
    })
    expect(schemas['upsert_account']).toMatchObject({
      type: { enum: ACCOUNT_TYPES },
      currency: { enum: CURRENCY_CODES },
    })
    expect(schemas['list_research']).toMatchObject({ status: { enum: RESEARCH_STATUSES } })
    expect(schemas['record_research_note']).toMatchObject({
      status: { enum: RESEARCH_STATUSES },
      intrinsicValue: {
        required: ['valuePerShare', 'currency'],
        properties: { method: { enum: VALUATION_METHODS } },
      },
      buyZone: { required: ['currency'] },
      scenarios: {
        items: { required: ['name'], properties: { probabilityPct: { minimum: 0, maximum: 100 } } },
      },
    })
    expect(schemas['manage_alert']).toMatchObject({
      rule: { enum: ALERT_RULES },
      cooldownHours: { minimum: 1 },
    })
  })

  it('answers nothing outside its own route', async () => {
    const response = await rpc('/mcp/extra', { key: KEY, keyId: 1, scope: 'read' })

    expect(response.status).toBe(404)
  })
})

describe('server/discover', () => {
  it('names itself with a title, a version, a website and an icon', async () => {
    const response = await mcpHandler.fetch(
      new Request(`${MCP_ORIGIN}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': '2026-07-28',
          'Mcp-Method': 'server/discover',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'server/discover',
          params: {
            _meta: {
              'io.modelcontextprotocol/protocolVersion': '2026-07-28',
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      }),
      envFor(),
      executionContext({ key: KEY, keyId: 1, scope: 'read' }),
    )
    const text = await response.text()

    expect(text).toContain('"title":"Portofoliu"')
    expect(text).toContain('icon-512.png')
    expect(text).toContain('"listChanged":false')
  })
})
