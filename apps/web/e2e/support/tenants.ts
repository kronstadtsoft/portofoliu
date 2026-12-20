import { createHash } from 'node:crypto'
import type { APIRequestContext, Browser, Page } from '@playwright/test'
import { expect } from '@playwright/test'
import { FRONT_DOOR_HEADER } from '@portfolio/shared'
import { cmsOrigin, frontDoorSecret } from './dev-vars'
import { cmsContext, cmsRequest, type Playwright, sessionToken } from './fixtures'
import { assertNonProductionOrigin, assertSafeProcessEnv } from './origin-guard'
import { E2E_PORT } from './paths'

export const TENANT_PASSWORD = 'e2e-tenant-password-2026'

export const TENANT_EMAIL_DOMAIN = 'e2e.invalid'

export interface Tenant {
  readonly id: number
  readonly email: string
  readonly marker: string
  readonly api: APIRequestContext
}

export function assertSafeCmsWrite(): void {
  assertSafeProcessEnv()
  assertNonProductionOrigin(cmsOrigin(), 'CMS_DEV_URL')
}

export function ownerContext(playwright: Playwright): Promise<APIRequestContext> {
  return cmsContext(playwright, sessionToken())
}

export async function createDoc(
  api: APIRequestContext,
  collection: string,
  body: Record<string, unknown>,
): Promise<number> {
  assertSafeCmsWrite()
  const response = await api.post(`/api/${collection}`, { data: body })
  expect(
    response.ok(),
    `create ${collection} answered ${response.status()}: ${await response.text()}`,
  ).toBe(true)
  const payload = (await response.json()) as { doc?: { id?: number } }
  const id = payload.doc?.id
  expect(typeof id, `create ${collection} returned no id`).toBe('number')
  return id as number
}

export async function patchDoc(
  api: APIRequestContext,
  collection: string,
  id: number,
  body: Record<string, unknown>,
): Promise<void> {
  assertSafeCmsWrite()
  const response = await api.patch(`/api/${collection}/${id}`, { data: body })
  expect(
    response.ok(),
    `patch ${collection}/${id} answered ${response.status()}: ${await response.text()}`,
  ).toBe(true)
}

export async function deleteDoc(
  api: APIRequestContext,
  collection: string,
  id: number,
): Promise<void> {
  assertSafeCmsWrite()
  const removed = await api.delete(`/api/${collection}/${id}`)
  expect(
    removed.ok(),
    `delete ${collection}/${id} answered ${removed.status()}: ${await removed.text()}`,
  ).toBe(true)
}

// Members sign in through apps/web; the public CMS login serves the owner's admin alone.
async function login(playwright: Playwright, email: string): Promise<APIRequestContext> {
  const anonymous = await cmsRequest(playwright, {
    Origin: cmsOrigin(),
    [FRONT_DOOR_HEADER]: frontDoorSecret(),
  })
  try {
    const response = await anonymous.post('/api/users/login', {
      data: { email, password: TENANT_PASSWORD },
    })
    expect(
      response.ok(),
      `login as ${email} answered ${response.status()}: ${await response.text()}`,
    ).toBe(true)
    const body = (await response.json()) as { token?: string }
    const token = body.token ?? ''
    expect(token, `login as ${email} returned no token`).not.toBe('')
    return await cmsContext(playwright, token)
  } finally {
    await anonymous.dispose()
  }
}

export async function createTenant(
  playwright: Playwright,
  owner: APIRequestContext,
  label: string,
  run: string,
): Promise<Tenant> {
  const marker = `e2e-${label}-${run}`
  const email = `${marker}@${TENANT_EMAIL_DOMAIN}`
  const id = await createDoc(owner, 'users', {
    name: marker,
    email,
    password: TENANT_PASSWORD,
    role: 'member',
    status: 'active',
    _verified: true,
  })
  return { id, email, marker, api: await login(playwright, email) }
}

/**
 * One address per tenant, from the range reserved for benchmarking (RFC 2544). Keyed on the
 * email because D1 hands a deleted tenant's id to the next one.
 */
function tenantAddress(tenant: Tenant): string {
  const [high, low] = createHash('sha256').update(tenant.email).digest()
  return `198.18.${high}.${low}`
}

/**
 * A browser signed in as a scratch tenant. The saved storage state belongs to the owner,
 * so a spec that writes through the UI has to open its own context and sign in properly —
 * once per file, because `/login` is rate limited per minute.
 */
export async function tenantPage(browser: Browser, tenant: Tenant): Promise<Page> {
  const context = await browser.newContext({
    baseURL: `http://localhost:${E2E_PORT}`,
    storageState: { cookies: [], origins: [] },
    // The /login limiter keys on CF-Connecting-IP. Locally no edge sets it, so without this
    // every tenant would share one bucket of 8 per minute and a fast run would fill it.
    extraHTTPHeaders: { 'CF-Connecting-IP': tenantAddress(tenant) },
  })
  const page = await context.newPage()
  await page.goto('/login')
  await page.getByLabel('Email').fill(tenant.email)
  await page.getByLabel('Password').fill(TENANT_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL('/')
  return page
}

export async function destroyTenant(owner: APIRequestContext, tenant: Tenant): Promise<void> {
  assertSafeCmsWrite()
  await tenant.api.dispose()
  const removed = await owner.delete(`/api/users/${tenant.id}`)
  expect(
    removed.ok(),
    `deleting tenant ${tenant.id} answered ${removed.status()}: ${await removed.text()}`,
  ).toBe(true)
}
