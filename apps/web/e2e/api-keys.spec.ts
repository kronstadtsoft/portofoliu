import type { APIRequestContext, APIResponse, Page } from '@playwright/test'
import { API_KEY_BODY_LENGTH, API_KEY_MARKER, apiKeyPrefixOf } from '@portfolio/shared'
import { ownerPassword } from './support/dev-vars'
import { cmsRequest, expect, type Playwright, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  TENANT_PASSWORD,
  type Tenant,
  tenantPage,
} from './support/tenants'

const TOKEN_SHAPE = new RegExp(`^${API_KEY_MARKER}[A-Za-z0-9_-]{${API_KEY_BODY_LENGTH}}$`)

const PERSONAL_KEY_STRATEGY = 'personal-api-key'

const SECONDS_A_DAY = 86_400

interface Minted {
  readonly id: number
  readonly key: string
}

interface World {
  readonly owner: APIRequestContext
  readonly ownerId: number
  readonly alice: Tenant
  readonly bob: Tenant
  readonly aliceTag: number
  readonly bobTag: number
  readonly page: Page
  readonly playwright: Playwright
}

let built: World | undefined

let writeKey: APIRequestContext | undefined

let writeKeyId = 0

let writePrefix = ''

let readKey: APIRequestContext | undefined

let ownerKeyId = 0

const world = (): World => {
  if (built === undefined) {
    throw new Error('the two scratch tenants were never created')
  }
  return built
}

const rw = (): APIRequestContext => {
  if (writeKey === undefined) {
    throw new Error('the read-write key was never minted')
  }
  return writeKey
}

const looksMinted = (token: string): boolean => TOKEN_SHAPE.test(token)

const meterHeader = (response: APIResponse, name: string): number => {
  const raw = response.headers()[name]
  expect(raw, `a keyed response carried no ${name} header`).toBeDefined()
  return Number(raw)
}

async function mintKey(
  api: APIRequestContext,
  label: string,
  scope: string,
  currentPassword = TENANT_PASSWORD,
): Promise<Minted> {
  const response = await api.post('/api/api-keys/mint', {
    data: { label, scope, currentPassword },
  })
  expect(response.ok(), `minting ${label} answered ${response.status()}`).toBe(true)
  const body = (await response.json()) as { doc?: { id?: number }; key?: string }
  expect(looksMinted(body.key ?? ''), `minting ${label} returned no pat_ token`).toBe(true)
  expect(typeof body.doc?.id, `minting ${label} returned no id to revoke it by`).toBe('number')
  return { id: body.doc?.id ?? 0, key: body.key ?? '' }
}

const keyForm = (page: Page) =>
  page.locator('form').filter({ has: page.locator('input[name=intent][value=api-key-create]') })

function keyContext(playwright: Playwright, key: string): Promise<APIRequestContext> {
  return cmsRequest(playwright, { Authorization: `Bearer ${key}` })
}

async function ownKeyCount(api: APIRequestContext, ownerId: number): Promise<number> {
  const response = await api.get(
    `/api/api-keys?depth=0&limit=1&where[owner][equals]=${String(ownerId)}`,
  )
  expect(response.ok(), `listing own keys answered ${response.status()}`).toBe(true)
  return ((await response.json()) as { totalDocs: number }).totalDocs
}

async function rowIdOfPrefix(api: APIRequestContext, prefix: string): Promise<number> {
  const response = await api.get('/api/api-keys?depth=0&limit=50&sort=-createdAt')
  expect(response.ok(), `listing keys answered ${response.status()}`).toBe(true)
  const { docs } = (await response.json()) as { docs: readonly { id: number; keyPrefix: string }[] }
  const found = docs.find((doc) => doc.keyPrefix === prefix)
  expect(found, 'the key minted through the form is not in the list').toBeDefined()
  return found?.id ?? 0
}

test.describe.configure({ mode: 'serial' })

test.use({ trace: 'off' })

test.describe('personal API keys', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const run = String(Date.now())
    const owner = await ownerContext(playwright)
    const me = (await (await owner.get('/api/users/me')).json()) as { user: { id: number } }
    const alice = await createTenant(playwright, owner, 'keys-alice', run)
    const bob = await createTenant(playwright, owner, 'keys-bob', run)
    built = {
      owner,
      ownerId: me.user.id,
      alice,
      bob,
      aliceTag: await createDoc(alice.api, 'tags', { name: `${alice.marker} tag` }),
      bobTag: await createDoc(bob.api, 'tags', { name: `${bob.marker} tag` }),
      page: await tenantPage(browser, alice),
      playwright,
    }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    if (ownerKeyId !== 0) {
      const revoked = await built.owner.delete(`/api/api-keys/${String(ownerKeyId)}`)
      expect(revoked.ok(), `revoking the owner's leftover key answered ${revoked.status()}`).toBe(
        true,
      )
    }
    await writeKey?.dispose()
    await readKey?.dispose()
    await built.page.context().close()
    await destroyTenant(built.owner, built.alice)
    await destroyTenant(built.owner, built.bob)
    await built.owner.dispose()
  })

  test('shows no keys until one is minted', async () => {
    const { page } = world()
    await page.goto('/settings')
    await expect(page.getByRole('heading', { level: 2, name: 'API keys' })).toBeVisible()
    await expect(page.getByText('No keys yet.')).toBeVisible()
  })

  test('shows the minted key once, and never again on reload', async () => {
    const { alice, page, playwright } = world()
    await page.getByLabel('What this key is for').fill('Laptop scripts')
    await page.getByLabel('What it may do').selectOption('read-write')
    await keyForm(page).getByLabel('Current password').fill(TENANT_PASSWORD)
    await page.getByRole('button', { name: 'Create a key' }).click()

    await expect(page.getByText('This is the only time the key is shown.')).toBeVisible()
    const revealed = (await page.locator('code').innerText()).trim()
    expect(looksMinted(revealed), 'the reveal did not show a pat_ token').toBe(true)

    await page.reload()
    await expect(page.locator('code')).toHaveCount(0)
    await expect(page.getByText(apiKeyPrefixOf(revealed))).toBeVisible()

    writeKey = await keyContext(playwright, revealed)
    writePrefix = apiKeyPrefixOf(revealed)
    writeKeyId = await rowIdOfPrefix(alice.api, writePrefix)
  })

  test('reads the account the key belongs to', async () => {
    const response = await rw().get('/api/users/me')
    expect(response.ok(), `/api/users/me answered ${response.status()}`).toBe(true)
    const { user } = (await response.json()) as {
      user: { email: string; _strategy: string } | null
    }
    expect(user?.email).toBe(world().alice.email)
    expect(user?._strategy).toBe(PERSONAL_KEY_STRATEGY)
  })

  test('refuses a read-only key every write', async () => {
    const { alice, aliceTag, playwright } = world()
    const minted = await mintKey(alice.api, 'Read only', 'read')
    readKey = await keyContext(playwright, minted.key)

    const listed = await readKey.get('/api/accounts?depth=0&limit=1')
    expect(listed.ok(), `a read key could not read accounts: ${listed.status()}`).toBe(true)

    const created = await readKey.post('/api/tags', { data: { name: 'written by a read key' } })
    expect(created.status(), 'a read key created a tag').toBe(403)

    const patched = await readKey.patch(`/api/tags/${String(aliceTag)}`, {
      data: { name: 'renamed by a read key' },
    })
    expect(patched.status(), 'a read key renamed a tag').toBe(403)

    const removed = await readKey.delete(`/api/tags/${String(aliceTag)}`)
    expect(removed.status(), 'a read key deleted a tag').toBe(403)
  })

  test('lets a read-write key write its own rows', async () => {
    const { alice } = world()
    const created = await rw().post('/api/tags?depth=0', {
      data: { name: `${alice.marker} minted`, owner: world().bob.id },
    })
    expect(created.ok(), `a read-write key was refused its own create: ${created.status()}`).toBe(
      true,
    )
    const { doc } = (await created.json()) as { doc: { owner: number } }
    expect(doc.owner, 'a key claimed a row for another tenant').toBe(alice.id)
  })

  test('shows a key nothing of the other tenant', async () => {
    const { bob, bobTag } = world()
    const key = rw()
    const byId = await key.get(`/api/tags/${String(bobTag)}?depth=0`)
    expect(byId.status(), "a key read the other tenant's tag").toBe(404)

    const listed = await key.get('/api/tags?depth=2&limit=200')
    expect(listed.ok()).toBe(true)
    expect(await listed.text(), 'a key listed the other tenant').not.toContain(bob.marker)
  })

  test('gives an owner-minted key no more reach than a member-minted one', async () => {
    const { alice, bob, owner, ownerId, playwright } = world()
    const before = await ownKeyCount(owner, ownerId)
    const minted = await mintKey(owner, 'Owner, read only', 'read', ownerPassword())
    ownerKeyId = minted.id
    const key = await keyContext(playwright, minted.key)
    try {
      const tags = await key.get('/api/tags?depth=2&limit=200')
      expect(tags.ok()).toBe(true)
      const body = await tags.text()
      expect(body, "the owner's key reached alice").not.toContain(alice.marker)
      expect(body, "the owner's key reached bob").not.toContain(bob.marker)

      const users = await key.get('/api/users?depth=0&limit=100')
      expect(users.ok()).toBe(true)
      expect(await users.text(), "the owner's key read the user table").not.toContain(alice.email)

      const keys = await key.get('/api/api-keys?depth=0&limit=50')
      expect(keys.status(), "the owner's key enumerated keys").toBe(403)

      const written = await key.post('/api/tags', { data: { name: 'written by the owner key' } })
      expect(written.status(), "the owner's read key wrote a row").toBe(403)
    } finally {
      await key.dispose()
    }

    const revoked = await owner.delete(`/api/api-keys/${String(ownerKeyId)}`)
    expect(revoked.ok(), `revoking the owner's key answered ${revoked.status()}`).toBe(true)
    ownerKeyId = 0
    expect(
      await ownKeyCount(owner, ownerId),
      "the owner's key list did not return to its prior count",
    ).toBe(before)
  })

  test('creates no key for a session that does not know the password', async () => {
    const { alice } = world()
    const response = await alice.api.post('/api/api-keys/mint', {
      data: { label: 'Borrowed browser', scope: 'read', currentPassword: 'not the password' },
    })
    expect(response.status(), 'a key was minted without the password').toBe(400)
    expect(((await response.json()) as { code?: string }).code).toBe('INVALID_CURRENT_PASSWORD')
  })

  test('refuses a key the endpoints the front door guards', async () => {
    const response = await rw().post('/api/users/forgot-password', {
      data: { email: world().alice.email },
    })
    expect(response.status(), 'a key opened a front-door endpoint').toBe(403)
    expect(await response.text()).toContain('not reachable from the public API')
  })

  test('paces a keyed response with the meter headers, and counts one down per call', async () => {
    const first = await rw().get('/api/tags?depth=0&limit=1')
    expect(first.ok(), `a keyed read answered ${first.status()}`).toBe(true)
    const limit = meterHeader(first, 'ratelimit-limit')
    const remaining = meterHeader(first, 'ratelimit-remaining')
    const reset = meterHeader(first, 'ratelimit-reset')
    expect(limit, 'the daily limit was not a positive number').toBeGreaterThan(0)
    expect(remaining, 'the call it was answering was not counted').toBeLessThan(limit)
    expect(reset, 'the reset was not seconds to the next UTC midnight').toBeGreaterThan(0)
    expect(reset, 'the reset was further off than a whole day').toBeLessThanOrEqual(SECONDS_A_DAY)
    const second = await rw().get('/api/tags?depth=0&limit=1')
    expect(meterHeader(second, 'ratelimit-limit'), 'the daily limit moved').toBe(limit)
    const left = meterHeader(second, 'ratelimit-remaining')
    expect(left, 'the meter did not move as the key spent').toBeLessThan(remaining)
  })

  test('counts the calls that key has made on the settings screen', async () => {
    const { page } = world()
    await page.goto('/settings')
    const row = page.locator('li').filter({ hasText: writePrefix })
    await expect(row, 'the key row counted nothing').toContainText(/[1-9]\d* operations? today/)
    const summary = page.locator('p').filter({ hasText: 'operations a day' })
    await expect(summary, 'the plan and its limits went unsaid').toContainText('requests a minute')
  })

  test('stops the key the moment it is revoked', async () => {
    const { alice } = world()
    const revoked = await alice.api.delete(`/api/api-keys/${String(writeKeyId)}`)
    expect(revoked.ok(), `revoking answered ${revoked.status()}`).toBe(true)

    const after = await rw().get('/api/tags?depth=0&limit=1')
    expect(after.status(), 'a revoked key was not told to stop').toBe(401)
    expect(after.headers()['www-authenticate'], 'the refusal named no reason').toContain(
      'invalid_token',
    )
  })
})
