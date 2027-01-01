import type { APIRequestContext, Page } from '@playwright/test'
import { MCP_KEY_LABEL_PREFIX, MCP_URL, WEB_ORIGIN } from '@portfolio/shared'
import {
  ALLOW_READ_ONLY_LABEL,
  ALLOW_READ_WRITE_LABEL,
  APPROVE_LABEL,
  CLIENT_NAME_NOTE,
  CONNECT_APPROVED_TITLE,
  CONNECT_DECLINED_TITLE,
  CONNECT_TITLE,
  DECLINE_LABEL,
  DESTINATION_NOTE,
  GRANT_ALLOWED,
  GRANT_REFUSED,
  REVOCATION_NOTE,
} from '../app/lib/connect'
import { mcpOrigin } from './support/dev-vars'
import { expect, type Playwright, test } from './support/fixtures'
import {
  CONNECT_REDIRECT_URI,
  MCP_PATH,
  mcpAnswer,
  mcpConfigured,
  type Pkce,
  pkcePair,
  READ_TOOLS,
  randomToken,
  registerClient,
  rpc,
  toolFailed,
  toolNames,
  toolText,
  WRITE_TOOLS,
} from './support/mcp'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

const CLIENT_NAME = 'Portofoliu e2e client'

const ASKED_SCOPE = 'read'

const READ_TOOL = 'list_accounts'

const TOOL_LIMIT = 50

const FOUND = 302

const FORBIDDEN = 403

const NOT_FOUND = 404
const UNAUTHORIZED = 401

interface KeyRow {
  readonly id: number
  readonly label: string
  readonly scope: string
}

interface World {
  readonly owner: APIRequestContext
  readonly tenant: Tenant
  readonly page: Page
  readonly mcp: APIRequestContext
  readonly accountName: string
}

let built: World | undefined

let clientId = ''

let pkce: Pkce | undefined

let state = ''

let ask = ''

let callbackPath = ''

let code = ''

let accessToken = ''

let keyId = 0

const world = (): World => {
  if (built === undefined) {
    throw new Error('the scratch tenant was never created')
  }
  return built
}

const pair = (): Pkce => {
  if (pkce === undefined) {
    throw new Error('the PKCE pair was never generated')
  }
  return pkce
}

const authorizeQuery = (
  challenge: string,
  asked = { client: clientId, scope: ASKED_SCOPE, state },
): string =>
  new URLSearchParams({
    response_type: 'code',
    client_id: asked.client,
    redirect_uri: CONNECT_REDIRECT_URI,
    scope: asked.scope,
    state: asked.state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: MCP_URL,
  }).toString()

const callTool = (
  name: string,
  args: Record<string, unknown> = { limit: TOOL_LIMIT },
): Promise<Record<string, unknown>> =>
  rpc(world().mcp, accessToken, 'tools/call', { name, arguments: args })

async function keyRows(api: APIRequestContext): Promise<readonly KeyRow[]> {
  const response = await api.get('/api/api-keys?depth=0&limit=50&sort=-createdAt')
  expect(response.ok(), `listing the tenant's keys answered ${response.status()}`).toBe(true)
  return ((await response.json()) as { docs: readonly KeyRow[] }).docs
}

async function askedOn(
  page: Page,
  asked: { client: string; scope: string; state: string },
  challenge: string,
): Promise<void> {
  const response = await world().mcp.get(`/authorize?${authorizeQuery(challenge, asked)}`, {
    maxRedirects: 0,
  })
  expect(response.status(), 'the MCP worker did not redirect the authorization').toBe(FOUND)
  const sealed = new URL(response.headers()['location'] ?? '').searchParams.get('ask') ?? ''
  await page.goto(`/connect?ask=${encodeURIComponent(sealed)}`)
}

// A 204 leaves the consent page on screen, as a client that hands the callback to a native app
// does, so the page has to stand on its own.
async function handedBack(page: Page, button: string): Promise<URL> {
  await page.unrouteAll()
  await page.route(
    (url) => url.pathname === '/callback',
    (route) => route.fulfill({ status: 204 }),
  )
  const handed = page.waitForRequest((request) => new URL(request.url()).pathname === '/callback')
  await page.getByRole('button', { name: button }).click()
  return new URL((await handed).url())
}

function mcpContext(playwright: Playwright): Promise<APIRequestContext> {
  return playwright.request.newContext({ baseURL: mcpOrigin() })
}

test.describe.configure({ mode: 'serial' })

test.use({ trace: 'off' })

test.describe('the MCP server, from consent to revocation', () => {
  // biome-ignore lint/suspicious/noSkippedTests: no MCP_DEV_URL means no deployed worker
  test.skip(
    () => !mcpConfigured(),
    'MCP_DEV_URL is not in apps/web/.dev.vars, so there is no deployed MCP worker to drive.',
  )

  test.beforeAll(async ({ browser, playwright }) => {
    if (!mcpConfigured()) {
      return
    }
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'mcp', String(Date.now()))
    const accountName = `${tenant.marker} custody`
    await createDoc(tenant.api, 'accounts', {
      name: accountName,
      type: 'broker',
      currency: 'EUR',
    })
    built = {
      owner,
      tenant,
      accountName,
      page: await tenantPage(browser, tenant),
      mcp: await mcpContext(playwright),
    }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    await built.mcp.dispose()
    await built.page.context().close()
    await destroyTenant(built.owner, built.tenant)
    await built.owner.dispose()
  })

  test('registers a client of its own through dynamic client registration', async () => {
    clientId = await registerClient(world().mcp, CLIENT_NAME, CONNECT_REDIRECT_URI)
    pkce = pkcePair()
    state = randomToken()
  })

  test("sends an authorization request to the member's own consent screen", async () => {
    const response = await world().mcp.get(`/authorize?${authorizeQuery(pair().challenge)}`, {
      maxRedirects: 0,
    })
    expect(response.status(), 'the MCP worker did not redirect the authorization').toBe(FOUND)
    const sentTo = new URL(response.headers()['location'] ?? '')
    expect(sentTo.origin, 'consent was not asked for on the web app').toBe(WEB_ORIGIN)
    expect(sentTo.pathname, 'consent was not asked for at /connect').toBe('/connect')
    ask = sentTo.searchParams.get('ask') ?? ''
    expect(ask !== '', 'the consent redirect carried no sealed ask').toBe(true)
  })

  test('names the client, the destination, the account and the scope before approval', async () => {
    const { page, tenant } = world()
    await page.goto(`/connect?ask=${encodeURIComponent(ask)}`)
    const asked = page.getByRole('main')
    await expect(page.getByRole('heading', { name: CONNECT_TITLE })).toBeVisible()
    await expect(asked.getByText(CLIENT_NAME, { exact: true })).toBeVisible()
    await expect(asked.getByText(CLIENT_NAME_NOTE)).toBeVisible()
    await expect(
      asked.getByText(new URL(CONNECT_REDIRECT_URI).origin, { exact: true }),
    ).toBeVisible()
    await expect(asked.getByText(DESTINATION_NOTE)).toBeVisible()
    await expect(asked.getByText(tenant.email, { exact: true })).toBeVisible()
    for (const line of [...GRANT_ALLOWED[ASKED_SCOPE], ...GRANT_REFUSED[ASKED_SCOPE]]) {
      await expect(asked.getByText(line.headline, { exact: true })).toBeVisible()
    }
    await expect(asked.getByText(REVOCATION_NOTE)).toBeVisible()
  })

  test('hands the approval back to the MCP worker as a one-shot grant', async () => {
    const { page } = world()
    const handed = await handedBack(page, APPROVE_LABEL)
    await expect(page.getByRole('heading', { name: CONNECT_APPROVED_TITLE })).toBeVisible()
    const grant = handed.searchParams.get('grant') ?? ''
    expect(grant !== '', 'the consent screen handed back no sealed grant').toBe(true)
    callbackPath = `/callback?grant=${encodeURIComponent(grant)}`
  })

  test('turns that grant into an authorization code for the client redirect', async () => {
    const response = await world().mcp.get(callbackPath, { maxRedirects: 0 })
    expect(response.status(), `the callback answered ${response.status()}`).toBe(FOUND)
    const back = new URL(response.headers()['location'] ?? '')
    expect(`${back.origin}${back.pathname}`, 'the code went elsewhere').toBe(CONNECT_REDIRECT_URI)
    expect(back.searchParams.get('state'), 'the state did not come back').toBe(state)
    code = back.searchParams.get('code') ?? ''
    expect(code !== '', 'the client redirect carried no authorization code').toBe(true)
  })

  test('exchanges the code and the PKCE verifier for an access token', async () => {
    const response = await world().mcp.post('/token', {
      form: {
        grant_type: 'authorization_code',
        code,
        redirect_uri: CONNECT_REDIRECT_URI,
        client_id: clientId,
        code_verifier: pair().verifier,
      },
    })
    expect(response.ok(), `the token endpoint answered ${response.status()}`).toBe(true)
    const body = (await response.json()) as {
      access_token?: string
      token_type?: string
      scope?: string
    }
    accessToken = body.access_token ?? ''
    expect(accessToken !== '', 'the token endpoint minted no access token').toBe(true)
    expect(body.token_type?.toLowerCase(), 'the token was not a bearer token').toBe('bearer')
    expect(body.scope, 'the grant was widened past what was approved').toBe(ASKED_SCOPE)
  })

  test('offers a read grant every read tool and no write tool at all', async () => {
    const names = toolNames(await rpc(world().mcp, accessToken, 'tools/list', {}))
    for (const tool of READ_TOOLS) {
      expect(names, `a read grant was not offered ${tool}`).toContain(tool)
    }
    for (const tool of WRITE_TOOLS) {
      expect(names, `a read grant was offered ${tool}`).not.toContain(tool)
    }
  })

  test("answers a read tool with the scratch tenant's own rows", async () => {
    const result = await callTool(READ_TOOL)
    expect(toolFailed(result), 'the read tool refused a freshly approved connection').toBe(false)
    expect(toolText(result), 'the tool did not return the row this account owns').toContain(
      world().accountName,
    )
  })

  test('reads the return of one account, and a week of net worth', async () => {
    const accounts = JSON.parse(toolText(await callTool(READ_TOOL))) as {
      rows: readonly { id: number; name: string }[]
    }
    const [account] = accounts.rows
    const earned = await callTool('portfolio_return', { accountId: account?.id })
    expect(toolFailed(earned), toolText(earned)).toBe(false)
    expect(toolText(earned)).toContain(world().accountName)

    const change = await callTool('net_worth_change', { period: '7d' })
    expect(toolFailed(change), toolText(change)).toBe(false)
    expect(JSON.parse(toolText(change))).toMatchObject({ baseCurrency: 'EUR', period: '7d' })
  })

  test('shows the connection as one revocable key on the account it acts for', async () => {
    const rows = (await keyRows(world().tenant.api)).filter((key) =>
      key.label.startsWith(MCP_KEY_LABEL_PREFIX),
    )
    expect(rows.length, 'approving did not leave exactly one connection key').toBe(1)
    const [row] = rows
    expect(row?.label, 'the key was not named after the client that asked').toContain(CLIENT_NAME)
    expect(row?.scope, 'the key was minted wider than the member approved').toBe(ASKED_SCOPE)
    keyId = row?.id ?? 0
  })

  test('answers nothing outside its own MCP route', async () => {
    const response = await world().mcp.post(`${MCP_PATH}/extra`, {
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    })
    expect(response.status(), 'the MCP route matched more than its own path').toBe(NOT_FOUND)
  })

  test('stops every tool the moment the member revokes that key', async () => {
    const revoked = await world().tenant.api.delete(`/api/api-keys/${String(keyId)}`)
    expect(revoked.ok(), `revoking the connection answered ${revoked.status()}`).toBe(true)

    const answer = await mcpAnswer(world().mcp, accessToken)
    expect(answer.status(), 'a revoked connection still answered a tool call').toBe(UNAUTHORIZED)
    expect(answer.headers()['www-authenticate'], 'the client was not told to reconnect').toContain(
      'invalid_token',
    )
    expect(await answer.text(), 'a revoked connection still returned account rows').not.toContain(
      world().accountName,
    )
  })

  test('refuses a replayed callback and mints no second key', async () => {
    const { mcp, tenant } = world()
    const before = (await keyRows(tenant.api)).length
    const replayed = await mcp.get(callbackPath, { maxRedirects: 0 })
    expect(replayed.status(), 'the same approval was honoured twice').toBe(FORBIDDEN)
    expect((await keyRows(tenant.api)).length, 'a replayed callback minted a key').toBe(before)
  })

  test('lets the member narrow a read and write request to reading only', async () => {
    const { mcp, page, tenant } = world()
    const client = await registerClient(mcp, `${CLIENT_NAME} narrowed`, CONNECT_REDIRECT_URI)
    const narrowed = pkcePair()
    const asked = { client, scope: 'read-write', state: randomToken() }
    await askedOn(page, asked, narrowed.challenge)
    for (const label of [ALLOW_READ_WRITE_LABEL, ALLOW_READ_ONLY_LABEL, DECLINE_LABEL]) {
      await expect(page.getByRole('button', { name: label })).toBeVisible()
    }
    const back = await handedBack(page, ALLOW_READ_ONLY_LABEL)
    const grant = encodeURIComponent(back.searchParams.get('grant') ?? '')
    const redeemed = await mcp.get(`/callback?grant=${grant}`, {
      maxRedirects: 0,
    })
    const narrowedCode = new URL(redeemed.headers()['location'] ?? '').searchParams.get('code')
    const token = await mcp.post('/token', {
      form: {
        grant_type: 'authorization_code',
        code: narrowedCode ?? '',
        redirect_uri: CONNECT_REDIRECT_URI,
        client_id: client,
        code_verifier: narrowed.verifier,
      },
    })
    const minted = (await token.json()) as { scope?: string; refresh_token?: string }
    expect(minted.scope, 'reading only was widened back to writing').toBe('read')

    const revoked = await mcp.post('/token', {
      form: { token: minted.refresh_token ?? '', client_id: client },
    })
    expect(revoked.ok(), `revoking from the client answered ${revoked.status()}`).toBe(true)
    await expect
      .poll(
        async () =>
          (await keyRows(tenant.api)).filter((key) => key.label.includes(`${CLIENT_NAME} narrowed`))
            .length,
        { message: 'revoking from the client left its key in Settings' },
      )
      .toBe(0)
  })

  test('answers the client access_denied when the member declines', async () => {
    const { mcp, page } = world()
    const client = await registerClient(mcp, `${CLIENT_NAME} declined`, CONNECT_REDIRECT_URI)
    const asked = { client, scope: 'read', state: randomToken() }
    await askedOn(page, asked, pkcePair().challenge)
    const back = await handedBack(page, DECLINE_LABEL)
    await expect(page.getByRole('heading', { name: CONNECT_DECLINED_TITLE })).toBeVisible()
    const answered = await mcp.get(`${back.pathname}${back.search}`, { maxRedirects: 0 })
    expect(answered.status(), 'the decline did not go back to the client').toBe(FOUND)
    const sent = new URL(answered.headers()['location'] ?? '')
    expect(`${sent.origin}${sent.pathname}`).toBe(CONNECT_REDIRECT_URI)
    expect(sent.searchParams.get('error')).toBe('access_denied')
    expect(sent.searchParams.get('state')).toBe(asked.state)
  })
})
