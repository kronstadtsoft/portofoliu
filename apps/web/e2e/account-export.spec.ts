import { readFile } from 'node:fs/promises'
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

const ZIP_MAGIC = 'PK'

let owner: APIRequestContext | undefined

let tenant: Tenant | undefined

let page: Page | undefined

test.describe.configure({ mode: 'serial' })

test.describe('downloading a copy of the account from settings', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    owner = await ownerContext(playwright)
    tenant = await createTenant(playwright, owner, 'export', String(Date.now()))
    await createDoc(tenant.api, 'accounts', {
      name: `${tenant.marker} account`,
      type: 'broker',
      currency: 'EUR',
    })
    page = await tenantPage(browser, tenant)
  })

  test.afterAll(async () => {
    await page?.context().close()
    if (owner !== undefined && tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner?.dispose()
  })

  test('the button saves a dated ZIP and leaves the page where it was', async () => {
    if (page === undefined) {
      throw new Error('the scratch tenant was never signed in')
    }
    await page.goto('/settings')
    await expect(page.getByRole('heading', { level: 2, name: 'Download your data' })).toBeVisible()

    const saving = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download my data' }).click()
    const download = await saving

    expect(download.suggestedFilename()).toMatch(/^portofoliu-\d{4}-\d{2}-\d{2}\.zip$/)
    const bytes = await readFile(await download.path())
    expect(bytes.subarray(0, 2).toString('latin1')).toBe(ZIP_MAGIC)
    expect(bytes.toString('latin1')).toContain('account.json')
    await expect(page).toHaveURL('/settings')
  })
})
