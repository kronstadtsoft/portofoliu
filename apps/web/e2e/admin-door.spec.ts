import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

const CMS_HOST = 'cms.portofoliu.app'

const ADMIN_LINK = 'Admin ↗'

const MEMBER_PAGES = ['/', '/holdings', '/research', '/calendar', '/accounts', '/settings'] as const

interface World {
  readonly owner: APIRequestContext
  readonly tenant: Tenant
  readonly page: Page
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the scratch tenant was never created')
  }
  return built
}

test.describe.configure({ mode: 'serial' })

test.describe('the CMS is out of the member experience', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'admin', String(Date.now()))
    built = { owner, tenant, page: await tenantPage(browser, tenant) }
    const account = await createDoc(tenant.api, 'accounts', {
      name: `${tenant.marker} bank`,
      type: 'bank',
      currency: 'EUR',
    })
    await createDoc(tenant.api, 'holdings', {
      name: `${tenant.marker} cash`,
      kind: 'cash',
      account,
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 100, currency: 'EUR' },
    })
    await createDoc(tenant.api, 'research', {
      company: `${tenant.marker} note`,
      status: 'watchlist',
    })
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    await built.page.context().close()
    await destroyTenant(built.owner, built.tenant)
    await built.owner.dispose()
  })

  test('no page a member can reach names the CMS address', async () => {
    const { page } = world()
    for (const path of MEMBER_PAGES) {
      await page.goto(path)
      const html = await page.content()
      expect(html, `${path} carries the CMS address`).not.toContain(CMS_HOST)
      await expect(page.locator('a[href*="/admin"]'), `${path} links to the admin`).toHaveCount(0)
      await expect(page.getByRole('link', { name: ADMIN_LINK })).toHaveCount(0)
    }
  })

  test('the owner keeps the admin door', async ({ page }) => {
    await page.goto('/')
    const admin = page.getByRole('link', { name: ADMIN_LINK })
    await expect(admin).toBeVisible()
    await expect(admin).toHaveAttribute('href', `https://${CMS_HOST}/admin`)
  })
})
