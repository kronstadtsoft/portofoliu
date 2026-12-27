import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { DEFAULT_USER_SETTINGS } from '@portfolio/shared'
import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

const SEEDED_MONTH = '2026-10'

const SEEDED_EVENT = 'Apple Q4 FY2026 earnings'

const SEEDED_EVENT_TYPE = 'Earnings'

const OTHER_TYPE = 'Ex-dividend'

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

function monthGrid(page: Page): Locator {
  return page.getByRole('region', { name: /calendar$/ })
}

function upcoming(page: Page): Locator {
  return page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Upcoming' }) })
    .locator('ul > li')
}

function currentMonthLabel(): string {
  return new Intl.DateTimeFormat('en-IE', {
    month: 'long',
    year: 'numeric',
    timeZone: DEFAULT_USER_SETTINGS.timeZone,
  }).format(new Date())
}

test('the current month renders', async ({ page }) => {
  await page.goto('/calendar')
  await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible()

  await expect(page.getByRole('heading', { level: 2, name: currentMonthLabel() })).toBeVisible()
  await expect(monthGrid(page)).toBeVisible()
  const cells = await monthGrid(page).locator('> div > div').count()
  expect(cells % 7).toBe(0)
  expect(cells).toBeGreaterThanOrEqual(7 + 28)
  await expect(page.getByRole('link', { name: 'Today' })).toHaveCount(0)
})

test('a month in the query string shows that month and its events', async ({ page }) => {
  await page.goto(`/calendar?month=${SEEDED_MONTH}`)
  await expect(page.getByRole('heading', { level: 2, name: 'October 2026' })).toBeVisible()
  await expect(monthGrid(page).getByTitle(`${SEEDED_EVENT_TYPE} — ${SEEDED_EVENT}`)).toBeVisible()
})

test('on a phone, a day leads to its events in the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/calendar?month=${SEEDED_MONTH}`)
  await monthGrid(page)
    .getByRole('link', { name: /^\d+ events? on / })
    .first()
    .click()
  await expect(page).toHaveURL(/month=2026-10#day-2026-10-\d\d$/)
  await expect(page.locator('li:target')).toBeInViewport()
})

test('another month links back to the current month', async ({ page }) => {
  await page.goto('/calendar?month=2020-01')
  await expect(page.getByRole('heading', { level: 2, name: 'January 2020' })).toBeVisible()

  await page.getByRole('link', { name: 'Today' }).click()
  await expect(page.getByRole('heading', { level: 2, name: currentMonthLabel() })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Today' })).toHaveCount(0)
})

test('the type filter narrows the month', async ({ page }) => {
  await page.goto(`/calendar?month=${SEEDED_MONTH}`)
  const chip = monthGrid(page).getByTitle(`${SEEDED_EVENT_TYPE} — ${SEEDED_EVENT}`)
  await expect(chip).toBeVisible()

  const filters = page.getByRole('navigation', { name: 'Filter by event type' })
  await filters.getByRole('link', { name: OTHER_TYPE, exact: true }).click()
  await expect(page).toHaveURL(`/calendar?month=${SEEDED_MONTH}&type=ex-dividend`)
  await expect(chip).toHaveCount(0)
  await expect(page.getByText('Nothing in this month.')).toBeVisible()

  await filters.getByRole('link', { name: SEEDED_EVENT_TYPE, exact: true }).click()
  await expect(page).toHaveURL(`/calendar?month=${SEEDED_MONTH}&type=earnings`)
  await expect(chip).toBeVisible()
})

test.describe('a scratch tenant with an upcoming event', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'calendar', String(Date.now()))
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

  test('the done toggle round-trips and leaves the event as it was found', async () => {
    const { page, tenant } = world()
    const title = `Done toggle ${Date.now()}`
    const today = new Date()
    const tomorrow = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1),
    )
    const id = String(
      await createDoc(tenant.api, 'events', {
        title,
        date: tomorrow.toISOString(),
        type: 'checkpoint',
      }),
    )
    const stored = async (): Promise<unknown> => {
      const response = await tenant.api.get(`/api/events/${id}`)
      expect(response.ok(), `reading event ${id} answered ${response.status()}`).toBe(true)
      return ((await response.json()) as { done?: unknown }).done
    }

    await page.goto('/calendar')
    const row = upcoming(page).filter({ hasText: title })
    await expect(row.locator('input[name="id"]')).toHaveValue(id)

    const toggle = row.getByRole('button')
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')

    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(await stored()).toBe(true)

    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(await stored()).toBe(false)

    await page.reload()
    await expect(row.locator('input[name="id"]')).toHaveValue(id)
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  })
})
