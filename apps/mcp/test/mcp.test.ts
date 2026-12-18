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
  list_accounts: ['limit', 'cursor', 'includeArchived'],
  list_holdings: ['query', 'kind', 'accountId', 'includeClosed', 'limit', 'cursor'],
  list_fx_rates: ['inPlayOnly'],
  list_price_log: ['limit', 'symbol', 'ok'],
  list_research: ['limit', 'cursor', 'status'],
  get_research_note: ['id'],
  list_calendar: ['from', 'to', 'type', 'includeDone', 'limit', 'cursor'],
  list_alerts: ['limit', 'eventLimit'],
}

const all: Record<string, string[]> = {
  ...reads,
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
        openWorldHint: tool.name === 'upsert_holding' || tool.name === 'record_research_note',
      })
      expect(JSON.stringify(tool)).not.toMatch(
        /\b(payload|cms|d1|r2|worker|password|credential|secret|shell|passport|ssn)\b|[\u2013\u2014]/i,
      )
      const schema = tool.inputSchema
      expect(Object.keys(schema.properties ?? {}).sort(alphabetical), tool.name).toEqual(
        [...(all[tool.name] ?? [])].sort(alphabetical),
      )
      expect(schema.required ?? [], tool.name).toEqual(
        tool.name === 'delete_alert' || tool.name === 'get_research_note' ? ['id'] : [],
      )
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
      list_accounts: { limit: 50, includeArchived: false },
      list_holdings: { limit: 25, includeClosed: false },
      list_fx_rates: { inPlayOnly: true },
      list_price_log: { limit: 25 },
      list_research: { limit: 50 },
      get_research_note: {},
      list_calendar: { limit: 25, includeDone: false },
      list_alerts: { limit: 50, eventLimit: 20 },
      upsert_holding: {},
      upsert_account: {},
      record_research_note: {},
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

const call = (name: string, args: Record<string, unknown>): Promise<Response> =>
  mcpHandler.fetch(
    new Request(`${MCP_ORIGIN}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'tools/call',
        'Mcp-Name': name,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name,
          arguments: args,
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

describe('a tool answer on the wire', () => {
  it.each([
    ['portfolio_summary', {}],
    ['list_holdings', {}],
    ['list_calendar', {}],
  ])(
    'carries %s as typed content that matches its output schema, and as text',
    async (name, args) => {
      const body = await (await call(name, args)).json<{
        result: { isError?: boolean; structuredContent?: unknown; content: { text: string }[] }
      }>()

      expect(body.result.isError ?? false, JSON.stringify(body.result.content)).toBe(false)
      expect(body.result.structuredContent).toEqual(JSON.parse(body.result.content[0]?.text ?? ''))
    },
  )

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
