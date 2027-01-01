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

test('a member sees every alert in one place, and can pause, delete and clear them there', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  const market = createMarketFixtures(owner)
  let tenant: Tenant | undefined
  try {
    const run = String(Date.now())
    tenant = await createTenant(playwright, owner, 'alerts-page', run)
    const page = await tenantPage(browser, tenant)
    await page.goto('/alerts')
    await expect(page.getByText('No alerts yet')).toBeVisible()

    const now = new Date().toISOString()
    const symbol = `A${run.slice(-9)}`
    await market.seedPrice({
      symbol,
      price: 22,
      currency: 'EUR',
      source: 'yahoo',
      fetchedAt: now,
      checkedAt: now,
    })
    const holding = await createDoc(tenant.api, 'holdings', {
      name: 'Rail company',
      kind: 'stock',
      valuation: 'price-feed',
      symbol,
      quantity: 15,
    })
    const note = await createDoc(tenant.api, 'research', {
      company: 'Brewery',
      status: 'watchlist',
      quoteSymbol: `B${run.slice(-9)}`,
      buyZone: { low: 10, high: 12, currency: 'EUR' },
    })
    const above = await createDoc(tenant.api, 'alerts', {
      holding,
      rule: 'crosses-above',
      threshold: 20,
      currency: 'EUR',
    })
    await createDoc(tenant.api, 'alerts', { research: note, rule: 'enters-buy-zone' })
    for (const price of [21, 22]) {
      await createDoc(owner, 'alert-events', {
        owner: tenant.id,
        alert: above,
        message: `Rail company passed ${price}`,
        price,
        currency: 'EUR',
        firedAt: new Date(Date.now() - price * 60_000).toISOString(),
      })
    }

    await page.goto('/')
    await page.getByRole('link', { name: 'See all your alerts' }).first().click()
    const watching = page.getByRole('listitem').filter({ has: page.getByRole('heading') })
    await expect(watching).toHaveCount(2)
    await expect(watching.nth(0)).toContainText('Brewery')
    await expect(watching.nth(0)).toContainText('Alerts when the price enters the buy zone.')
    await expect(watching.nth(1)).toContainText('crosses above 20.00 EUR')
    await expect(watching.nth(1)).toContainText('already above this level')

    await watching.nth(1).getByRole('button', { name: 'Pause' }).click()
    await watching.nth(1).getByRole('button', { name: 'Resume' }).click()
    await expect(watching.nth(1).getByRole('button', { name: 'Pause' })).toBeVisible()

    await page.getByRole('button', { name: 'Acknowledge: ' }).first().click()
    await expect(page.getByRole('button', { name: 'Acknowledge: ' })).toHaveCount(1)
    await expect(page.getByRole('heading', { name: 'Acknowledged before' })).toBeVisible()
    await createDoc(owner, 'alert-events', {
      owner: tenant.id,
      alert: above,
      message: 'Rail company passed 23',
      price: 23,
      currency: 'EUR',
      firedAt: new Date().toISOString(),
    })
    await page.reload()
    await page.getByRole('button', { name: 'Acknowledge all of these' }).click()
    await expect(page.getByText('Nothing new has fired.')).toBeVisible()
    await expect(page.getByText('Rail company passed 23')).toBeVisible()

    // A closed holding says so, and compares nothing any more.
    await tenant.api.patch(`/api/holdings/${holding}`, {
      data: { closedAt: new Date().toISOString() },
    })
    await page.reload()
    await expect(watching.nth(1)).toContainText('This holding is closed')
    await expect(watching.nth(1)).not.toContainText('already above this level')

    await watching.nth(0).getByText('Delete', { exact: true }).click()
    await watching.nth(0).getByRole('button', { name: 'Yes, delete this alert' }).click()
    await expect(watching).toHaveCount(1)
    await watching.getByRole('link', { name: 'Rail company' }).click()
    await expect(page).toHaveURL(new RegExp(`/holdings/${holding}/edit`))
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
