import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { mcpOrigin } from './support/dev-vars'
import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  TENANT_PASSWORD,
  type Tenant,
  tenantPage,
} from './support/tenants'
import { fieldError, netWorthStat } from './support/views'

const NEW_PASSWORD = 'scratch-tenant-2026-second'

const TAG = 'Scratch label'

const RENAMED_TAG = 'Renamed label'

interface World {
  readonly owner: APIRequestContext
  readonly tenant: Tenant
  readonly tag: number
  readonly page: Page
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the scratch tenant was never created')
  }
  return built
}

const here = (): Page => world().page

const passwordForm = (page: Page): Locator =>
  page.locator('form').filter({ has: page.locator('input[name=intent][value=password]') })

function tagRow(page: Page, label: string): Locator {
  return page.locator('li').filter({ has: page.getByLabel(`Name — ${label}`) })
}

test.describe.configure({ mode: 'serial' })

test.describe('the settings page', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'settings', String(Date.now()))
    const account = await createDoc(tenant.api, 'accounts', {
      name: `${tenant.marker} account`,
      type: 'bank',
      currency: 'GBP',
    })
    await createDoc(tenant.api, 'holdings', {
      name: 'Sterling deposit',
      account,
      kind: 'cash',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 1000, currency: 'GBP' },
    })
    const tag = await createDoc(tenant.api, 'tags', { name: TAG, color: '#123456' })
    built = { owner, tenant, tag, page: await tenantPage(browser, tenant) }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    await built.page.context().close()
    await destroyTenant(built.owner, built.tenant)
    await built.owner.dispose()
  })

  test('the sidebar reaches it', async () => {
    const page = here()
    await page.goto('/')
    await page.getByRole('link', { name: 'Settings' }).first().click()
    await expect(page).toHaveURL('/settings')
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
    await expect(page.getByLabel('Base currency')).toHaveValue('EUR')
  })

  test('the base currency changes and the dashboard re-denominates', async () => {
    const page = here()
    await page.goto('/settings')
    await expect(
      page.getByText(
        'Changing currency starts a fresh trend line. Daily totals are kept per currency.',
      ),
    ).toBeVisible()

    await page.getByLabel('Base currency').selectOption('GBP')
    await page.getByLabel('A price counts as stale after (minutes)').fill('90')
    await page.getByRole('button', { name: 'Save valuation settings' }).click()

    await expect(page).toHaveURL('/settings?saved=ledger')
    await expect(page.getByText('Saved. Every total is converted to GBP.')).toBeVisible()
    await expect(page.getByLabel('Base currency')).toHaveValue('GBP')
    await expect(page.getByLabel('A price counts as stale after (minutes)')).toHaveValue('90')

    await page.goto('/')
    await expect(netWorthStat(page).value).toHaveText(/^1,000\s*GBP$/)
  })

  test('a tag is renamed, recoloured, and then removed', async () => {
    const page = here()
    const { tag, tenant } = world()
    await page.goto('/settings')

    const row = tagRow(page, TAG)
    await row.getByLabel(`Name — ${TAG}`).fill(RENAMED_TAG)
    await row.getByLabel(`Colour — ${TAG}`).fill('#ff0000')
    await row.getByRole('button', { name: 'Save', exact: true }).click()

    await expect(page.getByText('Saved the tag.')).toBeVisible()
    const stored = await tenant.api.get(`/api/tags/${tag}`)
    expect(stored.ok()).toBe(true)
    expect((await stored.json()) as { name: string; color: string }).toMatchObject({
      name: RENAMED_TAG,
      color: '#ff0000',
    })

    const renamed = tagRow(page, RENAMED_TAG)
    await renamed.locator('summary').click()
    await renamed.getByRole('button', { name: `Yes, remove ${RENAMED_TAG}` }).click()

    await expect(page.getByText('Removed the tag.')).toBeVisible()
    await expect(page.getByLabel(`Name — ${RENAMED_TAG}`)).toHaveCount(0)
  })

  test('the wrong current password is refused against that field', async () => {
    const page = here()
    await page.goto('/settings')
    const form = passwordForm(page)
    await form.getByLabel('Current password').fill('not-the-password-2026')
    await form.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD)
    await form.getByLabel('Repeat the new password').fill(NEW_PASSWORD)
    await page.getByRole('button', { name: 'Change password' }).click()

    await expect(fieldError(page, 'That is not the password you have now.')).toBeVisible()
    await expect(page).toHaveURL('/settings')
    await expect(form.getByLabel('Current password')).toBeFocused()
  })

  test('changing the password keeps this device signed in, and the new one works', async () => {
    const page = here()
    await page.goto('/settings')
    const form = passwordForm(page)
    await form.getByLabel('Current password').fill(TENANT_PASSWORD)
    await form.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD)
    await form.getByLabel('Repeat the new password').fill(NEW_PASSWORD)
    await expect(
      form.getByLabel('Also disconnect assistants, API keys and the calendar link'),
    ).toBeChecked()
    await page.getByRole('button', { name: 'Change password' }).click()

    // Without an MCP worker the CMS cannot close the connections, and the notice says so.
    const saved = mcpOrigin() === '' ? 'password-partial' : 'password-disconnected'
    await expect(page).toHaveURL(`/settings?saved=${saved}`)
    await expect(
      page.getByText('Password changed. Every other device was signed out'),
    ).toBeVisible()

    await page.reload()
    await expect(page).toHaveURL(`/settings?saved=${saved}`)

    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page).toHaveURL('/login')
    await page.getByLabel('Email').fill(world().tenant.email)
    await page.getByLabel('Password').fill(NEW_PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()

    await page.waitForURL('/')
    await expect(page.getByRole('link', { name: 'Settings' }).first()).toBeVisible()
  })
})
