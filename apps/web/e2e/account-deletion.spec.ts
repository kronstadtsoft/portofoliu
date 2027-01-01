import type { APIRequestContext, Page } from '@playwright/test'
import { TENANT_COLLECTION_SLUGS } from '@portfolio/shared'
import { mcpOrigin } from './support/dev-vars'
import { cmsRequest, expect, type Playwright, test } from './support/fixtures'
import { createMarketFixtures, type MarketFixtures, runTeardown } from './support/market-fixtures'
import { type Connection, connectClient, mcpConfigured, mcpStatus } from './support/mcp'
import { tinyPdf } from './support/pdf'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  TENANT_PASSWORD,
  type Tenant,
  tenantPage,
} from './support/tenants'
import { fieldError } from './support/views'

type Estate = Readonly<Record<string, readonly number[]>>

interface World {
  readonly owner: APIRequestContext
  readonly market: MarketFixtures
  readonly tenant: Tenant
  readonly estate: Estate
  readonly page: Page
  readonly mcp: APIRequestContext | null
}

const deletionForm = (page: Page) =>
  page.locator('form').filter({ has: page.locator('input[name=intent][value=delete-account]') })

const CLIENT_NAME = 'Portofoliu erasure e2e client'

const QUOTE = 100

const OK = 200

const UNAUTHORIZED = 401

const REVOCATION_TIMEOUT = 90_000

const REVOCATION_INTERVALS = [1000, 2000, 5000]

const VERSIONED = ['holdings', 'research', 'policies'] as const

let built: World | undefined

let connection: Connection | undefined

interface Erasure {
  readonly at: string
  readonly owned: Estate
}

let erasure: Erasure | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the scratch tenant was never created')
  }
  return built
}

const mcpWorker = (): APIRequestContext => {
  const { mcp } = world()
  if (mcp === null) {
    throw new Error('MCP_DEV_URL is set, but no MCP client was created')
  }
  return mcp
}

const erased = (): Erasure => {
  if (erasure === undefined) {
    throw new Error('the account was never deleted')
  }
  return erasure
}

async function provisionedIds(tenant: Tenant, collection: string): Promise<readonly number[]> {
  const listed = await tenant.api.get(`/api/${collection}?depth=0&limit=100`)
  expect(listed.ok(), `listing ${collection} answered ${listed.status()}`).toBe(true)
  const { docs } = (await listed.json()) as { docs?: readonly { id: number }[] }
  const ids = (docs ?? []).map((doc) => doc.id)
  expect(ids.length, `provisioning left no ${collection} row`).toBeGreaterThan(0)
  return ids
}

async function ownedRows(owner: APIRequestContext, tenantId: number): Promise<Estate> {
  const lists = await Promise.all(
    TENANT_COLLECTION_SLUGS.map(async (collection) => {
      const listed = await owner.get(
        `/api/${collection}?depth=0&pagination=false&where[owner][equals]=${tenantId}`,
      )
      expect(listed.ok(), `listing ${collection} answered ${listed.status()}`).toBe(true)
      const { docs } = (await listed.json()) as { docs: readonly { id: number }[] }
      return [collection, docs.map((doc) => doc.id)] as const
    }),
  )
  return Object.fromEntries(lists)
}

// SQLite gives the highest deleted id to the next insert, so another worker's tenant can hold
// an erased id. Only a row created before the erasure survived it.
async function survivorCount(
  owner: APIRequestContext,
  collection: string,
  ids: readonly number[],
  before: string,
): Promise<number> {
  const listed = await owner.get(
    `/api/${collection}?depth=0&limit=1&where[id][in]=${ids.join(',')}&where[createdAt][less_than]=${before}`,
  )
  expect(listed.ok(), `listing ${collection} answered ${listed.status()}`).toBe(true)
  const { totalDocs } = (await listed.json()) as { totalDocs: number }
  return totalDocs
}

async function versionCount(
  owner: APIRequestContext,
  collection: string,
  tenantId: number,
  createdBefore?: string,
): Promise<number> {
  const before = createdBefore === undefined ? '' : `&where[createdAt][less_than]=${createdBefore}`
  const listed = await owner.get(
    `/api/${collection}/versions?depth=0&limit=1&where[version.owner][equals]=${tenantId}${before}`,
  )
  expect(listed.ok(), `listing ${collection} versions answered ${listed.status()}`).toBe(true)
  const { totalDocs } = (await listed.json()) as { totalDocs: number }
  return totalDocs
}

async function mintApiKey(tenant: Tenant): Promise<{ id: number; key: string }> {
  const response = await tenant.api.post('/api/api-keys/mint', {
    data: { label: `${tenant.marker} key`, scope: 'read', currentPassword: TENANT_PASSWORD },
  })
  expect(response.ok(), `minting a key answered ${response.status()}`).toBe(true)
  const { doc, key } = (await response.json()) as { doc: { id: number }; key: string }
  return { id: doc.id, key }
}

async function spendOneOperation(playwright: Playwright, key: string): Promise<void> {
  const keyed = await cmsRequest(playwright, { Authorization: `Bearer ${key}` })
  try {
    const read = await keyed.get('/api/tags?depth=0&limit=1')
    expect(read.ok(), `a keyed read answered ${read.status()}`).toBe(true)
  } finally {
    await keyed.dispose()
  }
}

async function uploadArtifact(tenant: Tenant, research: number): Promise<number> {
  const response = await tenant.api.post('/api/artifacts', {
    multipart: {
      file: {
        name: `${tenant.marker}.pdf`,
        mimeType: 'application/pdf',
        buffer: tinyPdf(tenant.marker),
      },
      _payload: JSON.stringify({ type: 'other', research, notes: tenant.marker }),
    },
  })
  expect(response.ok(), `artifact upload answered ${response.status()}`).toBe(true)
  const { doc } = (await response.json()) as { doc: { id: number } }
  return doc.id
}

async function madeCalendarLink(tenant: Tenant): Promise<number> {
  const made = await tenant.api.post('/api/calendar-links/mint')
  expect(made.status(), await made.text()).toBe(201)
  const [id] = await provisionedIds(tenant, 'calendar-links')
  if (id === undefined) {
    throw new Error('the calendar link was not stored')
  }
  return id
}

async function registeredPhone(tenant: Tenant): Promise<number> {
  const made = await tenant.api.post('/api/push-devices/register', {
    data: { platform: 'ios', token: tenant.id.toString(16).padStart(64, '0'), locale: 'en' },
  })
  expect(made.status(), await made.text()).toBe(200)
  const [id] = await provisionedIds(tenant, 'push-devices')
  if (id === undefined) {
    throw new Error('the phone was not stored')
  }
  return id
}

// A setup that was only begun is a row too, and asks for no code at the next sign-in.
async function begunTwoStep(tenant: Tenant): Promise<readonly number[]> {
  const begun = await tenant.api.post('/api/two-step/start', {
    data: { currentPassword: TENANT_PASSWORD },
  })
  expect(begun.ok(), `starting two-step sign-in answered ${begun.status()}`).toBe(true)
  return provisionedIds(tenant, 'two-step')
}

async function furnishEveryCollection(
  owner: APIRequestContext,
  tenant: Tenant,
  playwright: Playwright,
  quoteSymbol: string,
): Promise<Estate> {
  const minted = await mintApiKey(tenant)
  await spendOneOperation(playwright, minted.key)
  const account = await createDoc(tenant.api, 'accounts', {
    name: `${tenant.marker} account`,
    type: 'broker',
    currency: 'EUR',
  })
  const tag = await createDoc(tenant.api, 'tags', { name: `${tenant.marker} tag` })
  const research = await createDoc(tenant.api, 'research', {
    company: `${tenant.marker} company`,
    status: 'watchlist',
    quoteSymbol,
    tags: [tag],
  })
  const holding = await createDoc(tenant.api, 'holdings', {
    name: `${tenant.marker} holding`,
    account,
    kind: 'stock',
    valuation: 'manual',
    quantity: 1,
    manualValue: { amount: 1000, currency: 'EUR' },
  })
  const alert = await createDoc(tenant.api, 'alerts', {
    rule: 'crosses-above',
    research,
    threshold: 100,
    currency: 'EUR',
  })

  return {
    accounts: [account],
    'alert-events': [
      await createDoc(owner, 'alert-events', {
        owner: tenant.id,
        alert,
        firedAt: new Date().toISOString(),
        message: `${tenant.marker} fired`,
        price: 101,
        currency: 'EUR',
      }),
    ],
    alerts: [alert],
    'api-key-usage': await provisionedIds(tenant, 'api-key-usage'),
    'api-keys': [minted.id],
    artifacts: [await uploadArtifact(tenant, research)],
    'calendar-links': [await madeCalendarLink(tenant)],
    'checklist-templates': await provisionedIds(tenant, 'checklist-templates'),
    events: [
      await createDoc(tenant.api, 'events', {
        title: `${tenant.marker} event`,
        date: '2026-09-01T00:00:00.000Z',
        type: 'custom',
      }),
    ],
    holdings: [holding],
    policies: await provisionedIds(tenant, 'policies'),
    'push-devices': [await registeredPhone(tenant)],
    research: [research],
    snapshots: [
      await createDoc(owner, 'snapshots', {
        owner: tenant.id,
        date: '2026-08-01T00:00:00.000Z',
        baseCurrency: 'EUR',
        totalValue: 1000,
      }),
    ],
    tags: [tag],
    transactions: [
      await createDoc(tenant.api, 'transactions', {
        holding,
        type: 'dividend',
        date: '2026-08-01T00:00:00.000Z',
        amount: 10,
        currency: 'EUR',
      }),
    ],
    'two-step': await begunTwoStep(tenant),
    'user-settings': await provisionedIds(tenant, 'user-settings'),
  }
}

test.describe.configure({ mode: 'serial' })

test.describe('deleting the account from settings', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const market = createMarketFixtures(owner)
    let tenant: Tenant | undefined
    let page: Page | undefined
    let mcp: APIRequestContext | null = null
    try {
      const run = String(Date.now())
      const symbol = `E2E-DEL-${run}`
      await market.seedPrice({
        symbol,
        price: QUOTE,
        currency: 'EUR',
        source: 'yahoo',
        fetchedAt: new Date().toISOString(),
      })
      tenant = await createTenant(playwright, owner, 'erasure', run)
      const estate = await furnishEveryCollection(owner, tenant, playwright, symbol)
      page = await tenantPage(browser, tenant)
      mcp = mcpConfigured() ? await playwright.request.newContext({ baseURL: mcpOrigin() }) : null
      built = { owner, market, tenant, estate, page, mcp }
    } catch (error) {
      const createdMcp = mcp
      const createdPage = page
      const createdTenant = tenant
      await runTeardown([
        ...(createdMcp === null ? [] : [() => createdMcp.dispose()]),
        ...(createdPage === undefined ? [] : [() => createdPage.context().close()]),
        ...(createdTenant === undefined ? [] : [() => destroyTenant(owner, createdTenant)]),
        () => market.cleanup(),
        () => owner.dispose(),
      ]).catch(() => undefined)
      throw error
    }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    const current = built
    built = undefined
    const { mcp } = current
    await runTeardown([
      ...(mcp === null ? [] : [() => mcp.dispose()]),
      () => current.page.context().close(),
      ...(erasure === undefined
        ? [() => destroyTenant(current.owner, current.tenant)]
        : [() => current.tenant.api.dispose()]),
      () => current.market.cleanup(),
      () => current.owner.dispose(),
    ])
  })

  test('the scratch tenant owns a row in every tenant collection', async () => {
    const { estate, owner, tenant } = world()
    const owned = await ownedRows(owner, tenant.id)
    for (const collection of TENANT_COLLECTION_SLUGS) {
      expect(owned[collection]?.length ?? 0, collection).toBeGreaterThan(0)
      expect(owned[collection], collection).toEqual(
        expect.arrayContaining([...(estate[collection] ?? [])]),
      )
    }
  })

  test('and version history in each of the three versioned collections', async () => {
    const { owner, tenant } = world()
    for (const collection of VERSIONED) {
      expect(await versionCount(owner, collection, tenant.id), collection).toBeGreaterThan(0)
    }
  })

  test('a connected MCP client holds a live grant before any of this', async () => {
    // biome-ignore lint/suspicious/noSkippedTests: no MCP_DEV_URL means no deployed worker
    test.skip(
      !mcpConfigured(),
      'MCP_DEV_URL is not in apps/web/.dev.vars, so there is no deployed MCP worker to connect.',
    )
    const { page } = world()
    const mcp = mcpWorker()
    connection = await connectClient(page, mcp, CLIENT_NAME)

    expect(
      await mcpStatus(mcp, connection.accessToken),
      'the freshly approved connection could not call the MCP route',
    ).toBe(OK)
  })

  test('a mistyped address deletes nothing', async () => {
    const { page } = world()
    await page.goto('/settings')
    await expect(
      page.getByRole('heading', { level: 2, name: 'Delete this membership' }),
    ).toBeVisible()

    await page.getByLabel('Type your email address to confirm').fill('someone@e2e.invalid')
    await deletionForm(page).getByLabel('Current password').fill(TENANT_PASSWORD)
    await page.getByRole('button', { name: 'Delete this membership' }).click()

    await expect(
      fieldError(page, 'That is not the address you sign in with, so nothing was deleted.'),
    ).toBeVisible()
    await expect(page).toHaveURL('/settings')

    const still = await world().owner.get(`/api/users/${world().tenant.id}`)
    expect(still.ok(), 'the account was deleted by a mistyped confirmation').toBe(true)
  })

  test('the right address without the password deletes nothing', async () => {
    const { page } = world()
    await page.goto('/settings')
    await page.getByLabel('Type your email address to confirm').fill(world().tenant.email)
    await deletionForm(page).getByLabel('Current password').fill('not the password at all')
    await page.getByRole('button', { name: 'Delete this membership' }).click()

    await expect(fieldError(page, 'That is not the password you have now.')).toBeVisible()
    await expect(page).toHaveURL('/settings')
    const still = await world().owner.get(`/api/users/${world().tenant.id}`)
    expect(still.ok(), 'the account was deleted without its password').toBe(true)
  })

  test('a plain DELETE of the own user row is refused', async () => {
    const response = await world().tenant.api.delete(`/api/users/${world().tenant.id}`)
    expect(response.ok(), 'the membership was deleted without the password').toBe(false)
    const still = await world().owner.get(`/api/users/${world().tenant.id}`)
    expect(still.ok()).toBe(true)
  })

  test('typing the account email deletes it and lands on the farewell page', async () => {
    const { page } = world()
    await page.goto('/settings')
    const owned = await ownedRows(world().owner, world().tenant.id)
    erasure = { at: new Date().toISOString(), owned }
    await page.getByLabel('Type your email address to confirm').fill(world().tenant.email)
    await deletionForm(page).getByLabel('Current password').fill(TENANT_PASSWORD)
    await page.getByRole('button', { name: 'Delete this membership' }).click()

    await expect(page).toHaveURL('/farewell')
    await expect(page.getByRole('heading', { name: 'The membership is gone' })).toBeVisible()
  })

  test('the session is over, and signing in again is refused', async () => {
    const { page } = world()
    await page.goto('/settings')
    await expect(page).toHaveURL('/login?next=%2Fsettings')

    await page.getByLabel('Email').fill(world().tenant.email)
    await page.getByLabel('Password').fill(TENANT_PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByText('Wrong email or password.')).toBeVisible()
  })

  test('not one row of the account survives, in any collection, with its owner or without', async () => {
    const { owner, tenant } = world()
    const { at, owned } = erased()
    const counts = await Promise.all(
      Object.entries(owned)
        .filter(([, ids]) => ids.length > 0)
        .map(
          async ([collection, ids]) =>
            [collection, await survivorCount(owner, collection, ids, at)] as const,
        ),
    )
    expect(
      Object.fromEntries(counts.filter(([, count]) => count > 0)),
      'rows that survived',
    ).toEqual({})

    const account = await owner.get(
      `/api/users?depth=0&limit=1&where[email][equals]=${tenant.email}`,
    )
    expect(account.ok(), `listing users answered ${account.status()}`).toBe(true)
    const { totalDocs } = (await account.json()) as { totalDocs: number }
    expect(totalDocs, 'the user row survived its own deletion').toBe(0)
  })

  test('no version history survives, the versions tables holding whole documents', async () => {
    const { owner, tenant } = world()
    for (const collection of VERSIONED) {
      expect(await versionCount(owner, collection, tenant.id, erased().at), collection).toBe(0)
    }
  })

  test('no OAuth grant survives the erasure either, KV being outside the cascade', async () => {
    // biome-ignore lint/suspicious/noSkippedTests: no MCP_DEV_URL means no deployed worker
    test.skip(
      !mcpConfigured(),
      'MCP_DEV_URL is not in apps/web/.dev.vars, so no connection was made to revoke.',
    )
    test.setTimeout(REVOCATION_TIMEOUT + 30_000)
    const mcp = mcpWorker()
    if (connection === undefined) {
      throw new Error('no connection was made before the erasure')
    }
    const token = connection.accessToken

    await expect
      .poll(() => mcpStatus(mcp, token), {
        intervals: REVOCATION_INTERVALS,
        message: 'the access token still resolved to a grant, so the grant outlived the account',
        timeout: REVOCATION_TIMEOUT,
      })
      .toBe(UNAUTHORIZED)
  })
})
