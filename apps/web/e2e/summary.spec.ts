import { expect, test } from './support/fixtures'
import { createMarketFixtures, runTeardown } from './support/market-fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

const day = (daysFromNow: number) =>
  `${new Date(Date.now() + daysFromNow * 86_400_000).toISOString().slice(0, 10)}T00:00:00.000Z`

test('a member sees what changed in a week, why, and what comes next', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  const market = createMarketFixtures(owner)
  let tenant: Tenant | undefined
  try {
    const run = String(Date.now())
    tenant = await createTenant(playwright, owner, 'summary', run)
    const page = await tenantPage(browser, tenant)
    await page.goto('/summary')
    await expect(page.getByText('Nothing to sum up yet')).toBeVisible()

    const symbol = `S${run.slice(-9)}`
    const now = new Date().toISOString()
    await market.seedPrice({
      symbol,
      price: 12,
      currency: 'EUR',
      source: 'yahoo',
      fetchedAt: now,
      checkedAt: now,
    })
    const share = await createDoc(tenant.api, 'holdings', {
      name: 'Rail company',
      kind: 'stock',
      valuation: 'price-feed',
      symbol,
      quantity: 15,
    })
    const cash = await createDoc(tenant.api, 'holdings', {
      name: 'Savings',
      kind: 'cash',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 440, currency: 'EUR' },
    })
    await createDoc(tenant.api, 'transactions', {
      holding: share,
      type: 'dividend',
      date: day(-2),
      amount: 9,
      currency: 'EUR',
    })
    await createDoc(tenant.api, 'events', { title: 'Rail results', date: day(3), type: 'custom' })

    await page.goto('/summary')
    await expect(page.getByText('needs a stored total')).toBeVisible()
    await createDoc(owner, 'snapshots', {
      owner: tenant.id,
      date: day(-8),
      baseCurrency: 'EUR',
      totalValue: 600,
      breakdown: {
        holdings: [
          {
            holdingId: share,
            name: 'Rail company',
            kind: 'stock',
            valuation: 'price-feed',
            symbol,
            quantity: 10,
            unitMultiplier: 1,
            value: 100,
          },
          {
            holdingId: cash,
            name: 'Savings',
            kind: 'cash',
            valuation: 'manual',
            quantity: 1,
            unitMultiplier: 1,
            value: 500,
          },
        ],
      },
    })

    // A later day and a later event, which the week has to leave out.
    await createDoc(owner, 'snapshots', {
      owner: tenant.id,
      date: day(-3),
      baseCurrency: 'EUR',
      totalValue: 610,
      breakdown: { holdings: [] },
    })
    await createDoc(tenant.api, 'events', { title: 'Far results', date: day(20), type: 'custom' })

    await page.goto('/')
    await page.getByRole('link', { name: 'See what changed this week' }).click()
    const worth = page.getByRole('region', { name: 'Net worth' })
    await expect(worth).toContainText('Change in net worth+20.00')
    await expect(worth).toContainText('Prices and exchange rates+20.00')
    await expect(worth).toContainText('Bought, sold, added, removed+60.00')
    await expect(worth).toContainText('Values you entered−60.00')
    await expect(page.getByRole('region', { name: 'Rose the most' })).toContainText('Rail company')
    await expect(page.getByRole('region', { name: 'Transactions' })).toContainText('9.00')
    await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('Rail results')
    await expect(page.getByText('Far results')).toHaveCount(0)

    await page.getByRole('link', { name: 'Last month' }).click()
    await expect(page).toHaveURL(/period=last-month/u)
    await expect(page.getByRole('region', { name: 'Coming up' })).toHaveCount(0)
    await page.context().close()
  } finally {
    const made = tenant
    await runTeardown([
      market.cleanup,
      async () => {
        if (made !== undefined) {
          await destroyTenant(owner, made)
        }
      },
      () => owner.dispose(),
    ])
  }
})
