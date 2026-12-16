import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import {
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

interface World {
  readonly owner: APIRequestContext
  readonly tenant: Tenant
  readonly page: Page
}

let built: World | undefined

const here = (): Page => {
  if (built === undefined) {
    throw new Error('the scratch tenant was never created')
  }
  return built.page
}

test.describe.configure({ mode: 'serial' })

test.describe('connecting an assistant', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'assistant', String(Date.now()))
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

  test('an empty ledger offers the assistant as its first step', async () => {
    const page = here()
    await page.goto('/')
    await page.getByRole('link', { name: 'Connect an assistant' }).click()
    await expect(page).toHaveURL('/assistant')
    await expect(
      page.getByRole('heading', { level: 1, name: 'Connect your assistant' }),
    ).toBeVisible()
    await expect(page.getByText('https://mcp.portofoliu.app/mcp', { exact: true })).toBeVisible()
    await expect(
      page.getByRole('listitem').filter({ hasText: 'Add custom connector' }),
    ).toHaveCount(1)
    await expect(page.getByText('An AI assistant is connected to your membership.')).toHaveCount(0)
  })

  test('a member who has just set a password is pointed at the assistant once', async () => {
    const page = here()
    await page.goto('/?saved=joined')
    await expect(page.getByText('Your membership is ready.')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Connect an assistant' })).toHaveCount(1)
    await expect(page.getByText('Start your ledger')).toBeVisible()
  })

  test('settings links to the assistant page', async () => {
    const page = here()
    await page.goto('/settings')
    await page.getByRole('link', { name: 'Connect your assistant' }).click()
    await expect(page).toHaveURL('/assistant')
  })
})
