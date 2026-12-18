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
import { ADD_ALERT_RULE, alertRow, alertRows, alertsSection, openSection } from './support/views'

const AGENT_RULE = 'Alerts when the price crosses above 5,000.00 EUR.'

const FORM_RULE = 'Alerts when the price crosses below 10.00 EUR.'

const NOTHING_WATCHED = 'Nothing is watched on this holding yet.'

const DUPLICATE = 'That alert is already on this holding.'

const NO_FEED = 'This holding has no price feed, so there is no price to watch it against.'

async function addBelowTen(page: Page): Promise<void> {
  await openSection(page, ADD_ALERT_RULE)
  await page.getByLabel('Rule').selectOption('crosses-below')
  await page.getByLabel('Threshold').fill('10')
  await alertsSection(page).getByLabel('Currency').selectOption('EUR')
  await page.getByRole('button', { name: 'Add rule' }).click()
}

interface World {
  readonly owner: APIRequestContext
  readonly tenant: Tenant
  readonly page: Page
  readonly priced: number
  readonly manual: number
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the scratch tenant was never created')
  }
  return built
}

test.describe('alerts on a holding', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'holding-alerts', String(Date.now()))
    const priced = await createDoc(tenant.api, 'holdings', {
      name: 'ASML on the feed',
      kind: 'stock',
      valuation: 'price-feed',
      symbol: 'ASML.AS',
      quantity: 1,
    })
    const manual = await createDoc(tenant.api, 'holdings', {
      name: 'Cash by hand',
      kind: 'cash',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 100, currency: 'EUR', asOf: new Date().toISOString() },
    })
    built = { owner, tenant, page: await tenantPage(browser, tenant), priced, manual }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    await built.page.context().close()
    await destroyTenant(built.owner, built.tenant)
    await built.owner.dispose()
  })

  test('a priced holding with no alert says what an alert would do, and offers no zone rule', async () => {
    const { page, priced } = world()
    await page.goto(`/holdings/${priced}/edit`)

    await expect(alertsSection(page).getByText(NOTHING_WATCHED)).toBeVisible()
    await expect(
      alertsSection(page).getByRole('button', { name: 'Alert me when it enters the buy zone' }),
    ).toHaveCount(0)
  })

  test('an alert an agent wrote on the holding shows on the holding page', async () => {
    const { page, priced, tenant } = world()
    await createDoc(tenant.api, 'alerts', {
      holding: priced,
      rule: 'crosses-above',
      threshold: 5000,
      currency: 'EUR',
    })
    await page.goto(`/holdings/${priced}/edit`)

    await expect(alertRow(page, AGENT_RULE)).toContainText('has not fired yet')
  })

  test('the holding page pauses and resumes that alert', async () => {
    const { page, priced } = world()
    await alertRow(page, AGENT_RULE).getByRole('button', { name: 'Pause' }).click()
    await expect(alertRow(page, AGENT_RULE)).toContainText('paused')
    await expect(page).toHaveURL(new RegExp(`/holdings/${priced}/edit#alerts$`))
    await expect(page.getByRole('heading', { name: 'Alerts', exact: true })).toBeInViewport()

    await alertRow(page, AGENT_RULE).getByRole('button', { name: 'Resume' }).click()
    await expect(alertRow(page, AGENT_RULE)).not.toContainText('paused')
  })

  test('pausing an alert does not hide that the holding was saved somewhere else meanwhile', async () => {
    const { page, priced, tenant } = world()
    await page.goto(`/holdings/${priced}/edit`)
    await page.getByLabel('Name').fill('Typed here')
    const elsewhere = await tenant.api.patch(`/api/holdings/${priced}`, {
      data: { notes: 'Written in another tab' },
    })
    expect(elsewhere.ok()).toBe(true)

    await alertRow(page, AGENT_RULE).getByRole('button', { name: 'Pause' }).click()
    await expect(alertRow(page, AGENT_RULE)).toContainText('paused')
    await alertRow(page, AGENT_RULE).getByRole('button', { name: 'Resume' }).click()
    await expect(alertRow(page, AGENT_RULE)).not.toContainText('paused')

    await page.getByRole('button', { name: 'Save holding' }).click()
    await expect(page.getByText('This was saved somewhere else')).toBeVisible()
    await expect(page.getByLabel('Name')).toHaveValue('Typed here')
  })

  test('a threshold rule written on the holding page joins the list', async () => {
    const { page } = world()
    await addBelowTen(page)

    await expect(page).toHaveURL(new RegExp(`/holdings/${world().priced}/edit#alerts$`))
    await expect(alertRow(page, FORM_RULE)).toBeVisible()
    await expect(alertRows(page)).toHaveCount(2)
  })

  test('the same rule twice is refused as a duplicate on this holding', async () => {
    const { page } = world()
    await addBelowTen(page)

    await expect(alertsSection(page).getByRole('alert')).toHaveText(DUPLICATE)
    await expect(alertRows(page)).toHaveCount(2)
  })

  test('deleting an alert on the holding page takes only that rule', async () => {
    const { page } = world()
    const row = alertRow(page, AGENT_RULE)
    await row.getByText('Delete', { exact: true }).click()
    await row.getByRole('button', { name: 'Yes, delete this alert' }).click()

    await expect(alertRows(page)).toHaveCount(1)
    await expect(alertRow(page, FORM_RULE)).toBeVisible()
  })

  test('an inbox line for a holding alert links to the holding page', async () => {
    const { owner, page, priced, tenant } = world()
    const alert = await createDoc(tenant.api, 'alerts', {
      holding: priced,
      rule: 'day-move-exceeds-pct',
      threshold: 5,
    })
    const message = `ASML.AS moved +6.0% from the previous close, at ${Date.now()}`
    await createDoc(owner, 'alert-events', {
      owner: tenant.id,
      alert,
      firedAt: new Date().toISOString(),
      message,
      price: 700,
      currency: 'EUR',
    })
    await page.goto('/')

    const line = page.locator('li').filter({ hasText: message })
    await line.getByRole('link', { name: 'Manage the alert' }).click()
    await expect(page).toHaveURL(new RegExp(`/holdings/${priced}/edit#alerts$`))
  })

  test('a hand-valued holding has nothing to watch, and says why', async () => {
    const { page, manual } = world()
    await page.goto(`/holdings/${manual}/edit`)

    await expect(alertsSection(page).getByText(NO_FEED)).toBeVisible()
    await expect(alertsSection(page).getByText(ADD_ALERT_RULE)).toHaveCount(0)
  })
})
