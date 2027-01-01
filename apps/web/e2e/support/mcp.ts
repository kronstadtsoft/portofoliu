import { createHash, randomBytes } from 'node:crypto'
import type { APIRequestContext, APIResponse, Page } from '@playwright/test'
import { expect } from '@playwright/test'
import { type ApiKeyScope, MCP_URL } from '@portfolio/shared'
import { ALLOW_READ_WRITE_LABEL, APPROVE_LABEL } from '../../app/lib/connect'
import { mcpOrigin } from './dev-vars'

export const MCP_PROTOCOL_VERSION = '2026-07-28'

export const MCP_PATH = '/mcp'

export const CONNECT_REDIRECT_URI = 'https://e2e-mcp-client.invalid/redirect'

export const READ_TOOLS = [
  'portfolio_summary',
  'net_worth_history',
  'list_accounts',
  'list_holdings',
  'list_transactions',
  'holding_return',
  'portfolio_return',
  'portfolio_exposure',
  'net_worth_change',
  'dividends_to_record',
  'expected_income',
  'list_fx_rates',
  'list_price_log',
  'list_research',
  'get_research_note',
  'get_methodology',
  'list_calendar',
  'list_alerts',
] as const

export const WRITE_TOOLS = [
  'upsert_holding',
  'import_holdings',
  'record_transaction',
  'import_transactions',
  'upsert_account',
  'record_research_note',
  'log_research_update',
  'answer_checklist',
  'upsert_calendar_event',
  'set_allocation_targets',
  'manage_alert',
  'delete_alert',
] as const

const VERIFIER_BYTES = 32

const STATE_BYTES = 16

const RPC_ID = 1

const DATA_FIELD = 'data:'

export interface Pkce {
  readonly verifier: string
  readonly challenge: string
}

interface Registered {
  readonly client_id?: string
  readonly client_name?: string
  readonly token_endpoint_auth_method?: string
}

export function mcpConfigured(): boolean {
  return mcpOrigin() !== ''
}

export function randomToken(): string {
  return randomBytes(STATE_BYTES).toString('base64url')
}

export function pkcePair(): Pkce {
  const verifier = randomBytes(VERIFIER_BYTES).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

export async function registerClient(
  api: APIRequestContext,
  clientName: string,
  redirectUri: string,
): Promise<string> {
  const response = await api.post('/register', {
    // An address of its own, as each member has: the worker takes five registrations a minute from
    // one. Only a local worker believes this header. Cloudflare sets it on public traffic.
    headers: { 'CF-Connecting-IP': `2001:db8:${randomBytes(2).toString('hex')}::1` },
    data: {
      client_name: clientName,
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
  })
  expect(
    response.ok(),
    `client registration answered ${response.status()}: ${await response.text()}`,
  ).toBe(true)
  const body = (await response.json()) as Registered
  const clientId = body.client_id ?? ''
  expect(clientId !== '', 'client registration returned no client_id').toBe(true)
  expect(
    body.token_endpoint_auth_method,
    'the client was not registered as a public client, so PKCE would not be forced',
  ).toBe('none')
  expect(body.client_name, 'the registered client did not keep the name it asked for').toBe(
    clientName,
  )
  return clientId
}

function envelopeOf(response: APIResponse, body: string): Record<string, unknown> {
  const streamed = (response.headers()['content-type'] ?? '').includes('text/event-stream')
  if (!streamed) {
    return JSON.parse(body) as Record<string, unknown>
  }
  const frame = body.split('\n').find((line) => line.startsWith(DATA_FIELD)) ?? ''
  return JSON.parse(frame.slice(DATA_FIELD.length).trim()) as Record<string, unknown>
}

export async function rpc(
  api: APIRequestContext,
  token: string,
  method: string,
  params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await api.post(MCP_PATH, {
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': MCP_PROTOCOL_VERSION,
      'Mcp-Method': method,
      ...(typeof params['name'] === 'string' ? { 'Mcp-Name': params['name'] } : {}),
    },
    data: {
      jsonrpc: '2.0',
      id: RPC_ID,
      method,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION,
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    },
  })
  const body = await response.text()
  expect(response.ok(), `${method} answered ${response.status()}: ${body.slice(0, 400)}`).toBe(true)
  const envelope = envelopeOf(response, body)
  expect(envelope['error'], `${method} answered a JSON-RPC error`).toBeUndefined()
  const result = envelope['result']
  expect(typeof result === 'object' && result !== null, `${method} carried no result`).toBe(true)
  return result as Record<string, unknown>
}

export function toolNames(result: Record<string, unknown>): readonly string[] {
  const tools = (result['tools'] ?? []) as readonly { readonly name?: string }[]
  return tools.map((tool) => tool.name ?? '')
}

export function toolText(result: Record<string, unknown>): string {
  const content = (result['content'] ?? []) as readonly { readonly text?: string }[]
  return content.map((entry) => entry.text ?? '').join('\n')
}

export function toolFailed(result: Record<string, unknown>): boolean {
  return result['isError'] === true
}

const FOUND = 302

export interface Connection {
  readonly clientId: string
  readonly accessToken: string
}

async function sealedAsk(
  mcp: APIRequestContext,
  clientId: string,
  challenge: string,
  scope: ApiKeyScope,
): Promise<string> {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: CONNECT_REDIRECT_URI,
    scope,
    state: randomToken(),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: MCP_URL,
  })
  const response = await mcp.get(`/authorize?${query.toString()}`, { maxRedirects: 0 })
  expect(response.status(), `/authorize answered ${response.status()}`).toBe(FOUND)
  const sentTo = new URL(response.headers()['location'] ?? '')
  const ask = sentTo.searchParams.get('ask') ?? ''
  expect(ask !== '', 'the consent redirect carried no sealed ask').toBe(true)
  return ask
}

async function approvedGrant(page: Page, ask: string, button: string): Promise<string> {
  await page.route(
    (url) => url.pathname === '/callback',
    (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: 'e2e' }),
  )
  await page.goto(`/connect?ask=${encodeURIComponent(ask)}`)
  const handed = page.waitForRequest((request) => new URL(request.url()).pathname === '/callback')
  await page.getByRole('button', { name: button }).click()
  const grant = new URL((await handed).url()).searchParams.get('grant') ?? ''
  expect(grant !== '', 'the consent screen handed back no sealed grant').toBe(true)
  return grant
}

async function redeemedCode(mcp: APIRequestContext, grant: string): Promise<string> {
  const response = await mcp.get(`/callback?grant=${encodeURIComponent(grant)}`, {
    maxRedirects: 0,
  })
  expect(response.status(), `/callback answered ${response.status()}`).toBe(FOUND)
  const code = new URL(response.headers()['location'] ?? '').searchParams.get('code') ?? ''
  expect(code !== '', 'the client redirect carried no authorization code').toBe(true)
  return code
}

export async function connectClient(
  page: Page,
  mcp: APIRequestContext,
  clientName: string,
  scope: ApiKeyScope = 'read',
): Promise<Connection> {
  const clientId = await registerClient(mcp, clientName, CONNECT_REDIRECT_URI)
  const { verifier, challenge } = pkcePair()
  const button = scope === 'read' ? APPROVE_LABEL : ALLOW_READ_WRITE_LABEL
  const ask = await sealedAsk(mcp, clientId, challenge, scope)
  const code = await redeemedCode(mcp, await approvedGrant(page, ask, button))
  const response = await mcp.post('/token', {
    form: {
      grant_type: 'authorization_code',
      code,
      redirect_uri: CONNECT_REDIRECT_URI,
      client_id: clientId,
      code_verifier: verifier,
    },
  })
  expect(response.ok(), `the token endpoint answered ${response.status()}`).toBe(true)
  const accessToken = ((await response.json()) as { access_token?: string }).access_token ?? ''
  expect(accessToken !== '', 'the token endpoint minted no access token').toBe(true)
  return { clientId, accessToken }
}

export async function mcpStatus(mcp: APIRequestContext, token: string): Promise<number> {
  return (await mcpAnswer(mcp, token)).status()
}

export function mcpAnswer(mcp: APIRequestContext, token: string): Promise<APIResponse> {
  return mcp.post(MCP_PATH, {
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': MCP_PROTOCOL_VERSION,
      'Mcp-Method': 'tools/list',
    },
    data: {
      jsonrpc: '2.0',
      id: RPC_ID,
      method: 'tools/list',
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION,
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    },
  })
}
