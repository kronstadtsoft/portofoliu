import { createHmac } from 'node:crypto'
import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import {
  createTenant,
  destroyTenant,
  ownerContext,
  TENANT_PASSWORD,
  type Tenant,
  tenantPage,
} from './support/tenants'

const NOBODY = { cookies: [], origins: [] }

const STEP_SECONDS = 30

const NEW_PASSWORD = 'a second quiet ledger by the harbour'

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

// An authenticator app of its own, so that the test does not check our code with our code.
function codeAt(key32: string, step: number): string {
  const bits = Array.from(key32, (character) =>
    BASE32.indexOf(character).toString(2).padStart(5, '0'),
  ).join('')
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const mac = createHmac('sha1', key).update(counter).digest()
  const number = mac.readUInt32BE((mac.at(-1) ?? 0) & 0x0f) & 0x7f_ff_ff_ff
  return String(number % 1_000_000).padStart(6, '0')
}

const stepNow = (): number => Math.floor(Date.now() / 1000 / STEP_SECONDS)

interface World {
  readonly owner: APIRequestContext
  readonly tenant: Tenant
  readonly page: Page
}

let built: World | undefined

let secret = ''

let recovery: string[] = []

let used = 0

let password = TENANT_PASSWORD

const world = (): World => {
  if (built === undefined) {
    throw new Error('the scratch tenant was never created')
  }
  return built
}

/** A code no step has spent: the server takes one step early, so a second one needs no wait. */
async function freshCode(page: Page): Promise<string> {
  await expect
    .poll(() => stepNow() + 1 > used, { timeout: STEP_SECONDS * 1000 + 5000, intervals: [1000] })
    .toBe(true)
  used = Math.max(used + 1, stepNow())
  await page.bringToFront()
  return codeAt(secret, used)
}

async function signIn(page: Page, path = '/login'): Promise<void> {
  await page.goto(path)
  await page.getByLabel('Email').fill(world().tenant.email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

const recoveryCodesOn = (page: Page): Promise<string[]> =>
  page
    .getByRole('listitem')
    .filter({ hasText: /^([A-Z2-7]{4} ?){4}$/ })
    .allTextContents()

test.describe.configure({ mode: 'serial' })

test.describe('two-step sign-in', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'two-step', String(Date.now()))
    built = { owner, tenant, page: await tenantPage(browser, tenant) }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    await built.page.context().close()
    await destroyTenant(built.owner, built.tenant)
    await built.owner.dispose()
  })

  test('is turned on in Settings with the password and a code', async () => {
    const { page } = world()
    await page.goto('/settings')
    await page.getByRole('link', { name: 'It is off. Turn it on' }).click()
    await expect(page).toHaveURL(/\/settings\/two-step$/)

    await page.getByLabel('Current password', { exact: true }).fill('not the password')
    await page.getByRole('button', { name: 'Start' }).click()
    await expect(page.getByRole('alert')).toContainText('not the password you have now')

    await page.getByLabel('Current password', { exact: true }).fill(TENANT_PASSWORD)
    await page.getByRole('button', { name: 'Start' }).click()
    await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible()
    secret = ((await page.locator('code').textContent()) ?? '').replaceAll(' ', '')
    expect(secret).toMatch(/^[A-Z2-7]{32}$/)

    // A mistyped code keeps the same QR code on the page.
    await page.getByLabel('Code from your app').fill('000000')
    await page.getByRole('button', { name: 'Turn it on' }).click()
    await expect(page.getByRole('alert')).toContainText('That code is not right')
    expect(((await page.locator('code').textContent()) ?? '').replaceAll(' ', '')).toBe(secret)

    await page.getByLabel('Code from your app').fill(await freshCode(page))
    await page.getByRole('button', { name: 'Turn it on' }).click()
    await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible()
    recovery = await recoveryCodesOn(page)
    expect(recovery).toHaveLength(10)

    // The codes are shown once.
    await page.getByRole('link', { name: 'I saved them' }).click()
    await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeHidden()
    await expect(page.getByText('You have 10 recovery codes left.')).toBeVisible()
  })

  test('asks for the code after the password, and goes on to the page that was asked for', async ({
    browser,
  }) => {
    const context = await browser.newContext({ storageState: NOBODY })
    const page = await context.newPage()
    await signIn(page, '/login?next=%2Fholdings')
    await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible()

    // The password alone opens nothing.
    const peek = await context.newPage()
    await peek.goto('/holdings')
    await expect(peek).toHaveURL(/\/login/)
    await peek.close()

    await page.getByLabel('Code').fill('000000')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('alert')).toContainText('That code is not right')

    await page.getByLabel('Code').fill(await freshCode(page))
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(/\/holdings$/)
    await context.close()
  })

  test('takes a recovery code once', async ({ browser }) => {
    const [code = ''] = recovery
    const context = await browser.newContext({ storageState: NOBODY })
    const page = await context.newPage()
    await signIn(page)
    await page.getByLabel('Code').fill(code.toLowerCase())
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).not.toHaveURL(/\/login/)

    // That code may have been the last one, so this session can make new ones without another.
    await page.goto('/settings/two-step')
    await expect(page.getByText('You signed in with a recovery code')).toBeVisible()
    await expect(page.getByLabel('Code')).toBeHidden()
    await page.getByLabel('Current password', { exact: true }).fill(TENANT_PASSWORD)
    await page.getByRole('button', { name: 'Make new recovery codes' }).click()
    await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible()
    const [fresh = ''] = await recoveryCodesOn(page)
    await page.getByRole('link', { name: 'I saved them' }).click()
    await expect(page.getByLabel('Code')).toBeHidden()

    // A later sign-in with a recovery code takes that right over, and the open page asks for one.
    const other = await browser.newContext({ storageState: NOBODY })
    const later = await other.newPage()
    await signIn(later)
    await later.getByLabel('Code').fill(fresh)
    await later.getByRole('button', { name: 'Sign in' }).click()
    await expect(later).not.toHaveURL(/\/login/)
    await other.close()
    await page.getByLabel('Current password', { exact: true }).fill(TENANT_PASSWORD)
    await page.getByRole('button', { name: 'Turn it off' }).click()
    await expect(page.getByRole('alert')).toContainText('Type a code from your app')
    await expect(page.getByLabel('Code')).toBeVisible()

    await context.clearCookies()
    await signIn(page)
    await page.getByLabel('Code').fill(code)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('alert')).toContainText('That code is not right')
    await context.close()
  })

  test('sends a visitor with no first step back to the sign-in form', async ({ browser }) => {
    const context = await browser.newContext({ storageState: NOBODY })
    const page = await context.newPage()
    await page.goto('/login/code?next=%2Fholdings')
    await expect(page).toHaveURL(/\/login\?next=%2Fholdings$/)
    await context.close()
  })

  test('asks for a code after a password change, and comes back to Settings', async () => {
    const { page } = world()
    await page.goto('/settings')
    const form = page.locator('form').filter({ has: page.getByLabel('Repeat the new password') })
    await form.getByLabel('Current password', { exact: true }).fill(TENANT_PASSWORD)
    await form.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD)
    await form.getByLabel('Repeat the new password', { exact: true }).fill(NEW_PASSWORD)
    await form.getByRole('button', { name: 'Change password' }).click()
    password = NEW_PASSWORD
    await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible()
    await page.getByLabel('Code').fill(await freshCode(page))
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(/\/settings\?saved=/)
  })

  test('is turned off with the password and a code', async ({ browser }) => {
    const { page } = world()
    await page.goto('/settings/two-step')
    await page.getByLabel('Current password', { exact: true }).fill(password)
    await page.getByLabel('Code').fill(await freshCode(page))
    await page.getByRole('button', { name: 'Turn it off' }).click()
    await expect(page.getByText('Two-step sign-in is off.')).toBeVisible()

    const context = await browser.newContext({ storageState: NOBODY })
    const fresh = await context.newPage()
    await signIn(fresh)
    await expect(fresh).not.toHaveURL(/\/login/)
    await context.close()
  })
})
