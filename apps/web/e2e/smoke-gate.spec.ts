import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import {
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'
import { netWorthStat, openSection } from './support/views'

const CMS_HOST = 'cms.portofoliu.app'

const MEMBER_PAGES = ['/', '/holdings', '/research', '/calendar', '/accounts', '/settings'] as const

const FEED_HOLDING = 'Gate FTSE All-World'

const MANUAL_HOLDING = 'Gate emergency cash'

const COMPANY = 'Gate Smoke Co'

const TAG = 'gate-smoke-tag'

const EVENT = 'Gate earnings call'

const EVENT_DATE = '2027-04-14'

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

const here = (): Page => world().page

test.describe.configure({ mode: 'serial' })

test.describe('final-gate smoke pass', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'gate', String(Date.now()))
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

  test('the empty dashboard shows the onboarding card', async () => {
    const page = here()
    await page.goto('/')
    await expect(page.getByText('Start your ledger')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible()
  })

  test('the first account is created through the onboarding flow', async () => {
    const page = here()
    await page.goto('/')
    await page.getByRole('link', { name: 'Create an account' }).click()
    await page.getByLabel('Name').fill('Gate Broker')
    await page.getByLabel('Type').selectOption('broker')
    await page.getByLabel('Currency').selectOption('EUR')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByText('Added Gate Broker.')).toBeVisible()

    await page.goto('/holdings/new')
    await expect(page.getByLabel('Account')).toHaveValue(/\d+/)
  })

  test('a price-feed holding is added', async () => {
    const page = here()
    await page.goto('/holdings/new')
    await page.getByLabel('Name').fill(FEED_HOLDING)
    await page.getByLabel('Kind').selectOption('etf')
    await expect(page.getByRole('radio', { name: 'Priced by feed' })).toBeChecked()
    await page.getByLabel('Symbol').fill('VWRA.L')
    await page.locator('#feedQuantity').fill('3')
    await page.getByRole('button', { name: 'Add holding' }).click()
    await expect(page.getByText(`Added ${FEED_HOLDING}. Price on its way.`)).toBeVisible()
    await expect(page.getByRole('link', { name: FEED_HOLDING })).toBeVisible()
  })

  test('a manual holding is added', async () => {
    const page = here()
    await page.goto('/holdings/new')
    await page.getByLabel('Name').fill(MANUAL_HOLDING)
    await page.getByLabel('Kind').selectOption('cash')
    await expect(page.getByRole('radio', { name: 'Valued by hand' })).toBeChecked()
    await page.getByLabel('Current value', { exact: true }).fill('1500')
    await page.getByLabel('Current value currency').selectOption('EUR')
    await page.getByRole('button', { name: 'Add holding' }).click()
    await expect(page.getByText(`Added ${MANUAL_HOLDING}.`)).toBeVisible()
    await expect(page.getByRole('link', { name: MANUAL_HOLDING })).toBeVisible()
  })

  test('a research note is filed with a tag created inline', async () => {
    const page = here()
    await page.goto('/research/new')
    await page.getByLabel('Company').fill(COMPANY)
    await page.getByLabel('Ticker').fill('GATE.L')
    await page.getByLabel('Status').selectOption('researching')
    await page.getByLabel('New tag').fill(TAG)
    await page.getByLabel('Thesis').fill('A smoke-test thesis in plain text.')
    await page.getByRole('button', { name: 'Save note' }).click()
    await expect(page).toHaveURL(/\/research\/\d+\?saved=added$/)
    await expect(page.getByText(`Filed ${COMPANY}.`)).toBeVisible()
    await expect(page.getByText(TAG)).toBeVisible()
  })

  test('an update joins the note timeline', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: COMPANY }).click()
    await openSection(page, 'Add an update')
    await page.getByLabel('Date').fill('2026-08-01')
    await page.getByLabel('Note', { exact: true }).fill('Smoke-pass update entry.')
    await page.getByRole('button', { name: 'Add update' }).click()
    await expect(page.getByText(`Logged an update to ${COMPANY}.`)).toBeVisible()
    await expect(page.getByText('Smoke-pass update entry.')).toBeVisible()
  })

  test('an earnings event linked to the holding is saved', async () => {
    const page = here()
    await page.goto(`/calendar/new?date=${EVENT_DATE}`)
    await page.getByLabel('Title').fill(EVENT)
    await page.getByLabel('Type').selectOption('earnings')
    await page.getByLabel('Link to').selectOption({ label: FEED_HOLDING })
    await page.getByRole('button', { name: 'Add event' }).click()
    await expect(page).toHaveURL(/\/calendar\?month=2027-04&saved=added&id=\d+/)
    await expect(page.getByText(`Added ${EVENT}.`)).toBeVisible()
    await expect(page.getByTitle(`Earnings — ${EVENT}`)).toBeVisible()
  })

  test('the base currency changes and the dashboard follows', async () => {
    const page = here()
    await page.goto('/settings')
    await expect(page.getByLabel('Base currency')).toHaveValue('EUR')
    await page.getByLabel('Base currency').selectOption('GBP')
    await page.getByRole('button', { name: 'Save valuation settings' }).click()
    await expect(page).toHaveURL('/settings?saved=ledger')
    await expect(page.getByText('Saved. Every total is converted to GBP.')).toBeVisible()

    await page.goto('/')
    await expect(netWorthStat(page).value).toContainText('GBP')
  })

  test('no member page names the CMS or links to the admin', async () => {
    const page = here()
    for (const path of MEMBER_PAGES) {
      await page.goto(path)
      const html = await page.content()
      expect(html, `${path} carries the CMS address`).not.toContain(CMS_HOST)
      await expect(page.locator('a[href*="/admin"]'), `${path} links to the admin`).toHaveCount(0)
      await expect(page.getByRole('link', { name: 'Admin ↗' })).toHaveCount(0)
    }
  })
})
