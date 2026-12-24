import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { createMarketFixtures, type MarketFixtures, runTeardown } from './support/market-fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'
import { holdingsTotal, openGroupTitles } from './support/views'

const FUND = 'Global fund'
const FLAT = 'Apartament Timișoara'
const SOLD = 'Sold shares'
const NOTE = 'Global fund manager'

interface World {
  readonly owner: APIRequestContext
  readonly market: MarketFixtures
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

const totalFound = (page: Page): Locator =>
  page.locator('div', { has: page.getByText('Total found', { exact: true }) }).last()

test.describe('finding a holding, opening its note and hiding amounts', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const market = createMarketFixtures(owner)
    const run = String(Date.now())
    const symbol = `E2E-FND-${run}`
    const now = new Date().toISOString()
    await market.seedPrice({
      symbol,
      price: 50,
      currency: 'EUR',
      source: 'yahoo',
      fetchedAt: now,
      quotedAt: now,
    })
    const tenant = await createTenant(playwright, owner, 'finding', run)
    const broker = await createDoc(tenant.api, 'accounts', {
      name: 'Revolut',
      type: 'broker',
      currency: 'EUR',
    })
    await createDoc(tenant.api, 'holdings', {
      name: FUND,
      account: broker,
      kind: 'etf',
      valuation: 'price-feed',
      symbol,
      quantity: 37,
    })
    await createDoc(tenant.api, 'holdings', {
      name: FLAT,
      kind: 'real-estate',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 98_765, currency: 'EUR' },
    })
    await createDoc(tenant.api, 'holdings', {
      name: SOLD,
      account: broker,
      kind: 'stock',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 10, currency: 'EUR' },
      closedAt: now,
    })
    await createDoc(tenant.api, 'research', { company: NOTE, quoteSymbol: symbol })
    built = { owner, market, tenant, page: await tenantPage(browser, tenant) }
  })

  test.afterAll(async () => {
    const world = built
    if (world === undefined) {
      return
    }
    await runTeardown([
      () => world.page.context().close(),
      () => destroyTenant(world.owner, world.tenant),
      () => world.market.cleanup(),
      () => world.owner.dispose(),
    ])
  })

  test('the search finds by name without accents, by account and in closed holdings', async () => {
    const page = here()
    await page.goto('/holdings')
    await expect(openGroupTitles(page)).toHaveCount(2)
    const search = page.getByRole('searchbox', { name: 'Search holdings' })

    await search.fill('timisoara')
    await expect(page.getByRole('status')).toHaveText('1 holding found')
    await expect(openGroupTitles(page)).toHaveCount(1)
    await expect(totalFound(page)).toContainText('98,765.00')

    await search.fill('revolut')
    await expect(page.getByRole('status')).toHaveText('2 holdings found')
    await expect(page.getByRole('link', { name: SOLD })).toBeVisible()
    await expect(totalFound(page)).toContainText('1,850.00')

    await search.fill('nothing like this')
    await expect(page.getByRole('status')).toHaveText('No holding matches')

    await search.fill('')
    await expect(openGroupTitles(page)).toHaveCount(2)
    await expect(holdingsTotal(page)).toContainText('100,615.00')
  })

  test('a holding opens the note on its symbol, and the note leads back', async () => {
    const page = here()
    await page.goto('/holdings')
    await page.getByRole('link', { name: `Research note on ${FUND}` }).click()
    await expect(page.getByRole('heading', { level: 1, name: NOTE })).toBeVisible()
    await expect(page.getByText('You hold')).toContainText(`${FUND} × 37`)
    await page.getByRole('link', { name: FUND, exact: true }).click()
    await expect(page).toHaveURL(/\/holdings\/\d+\/edit$/u)
  })

  test('hidden amounts stay hidden from the first paint until they are shown again', async () => {
    const page = here()
    await page.goto('/')
    await page.getByRole('button', { name: 'Hide amounts' }).click()
    await expect(page.getByRole('button', { name: 'Show amounts' })).toBeVisible()

    for (const path of ['/', '/holdings', '/holdings?group=category']) {
      const response = await page.goto(path)
      // The page as the server sent it, without the data that its scripts carry.
      const painted = await page.evaluate(
        (html) => {
          const { body } = new DOMParser().parseFromString(html, 'text/html')
          for (const script of body.querySelectorAll('script')) {
            script.remove()
          }
          return body.innerHTML
        },
        (await response?.text()) ?? '',
      )
      expect(painted).toContain('•••••')
      const figures = ['100,615', '98,765', '1,850', '>37<']
      expect(figures.filter((figure) => painted.includes(figure))).toEqual([])
      await expect(page.locator('main')).toContainText('98.2%')
    }

    await page.getByRole('button', { name: 'Show amounts' }).click()
    await expect(holdingsTotal(page)).toContainText('100,615.00')
    await page.reload()
    await expect(holdingsTotal(page)).toContainText('100,615.00')
  })
})
