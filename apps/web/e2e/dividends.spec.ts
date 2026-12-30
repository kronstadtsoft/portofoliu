import { expect, test } from './support/fixtures'
import { createMarketFixtures, runTeardown } from './support/market-fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  patchDoc,
  type Tenant,
  tenantPage,
} from './support/tenants'

const DAY_MS = 86_400_000

test('a member records one dividend from its estimate and skips another', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  const market = createMarketFixtures(owner)
  let tenant: Tenant | undefined
  try {
    const run = String(Date.now())
    const now = new Date().toISOString()
    const dayBefore = (days: number): string =>
      `${new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10)}T00:00:00.000Z`
    tenant = await createTenant(playwright, owner, 'dividends', run)
    const symbols = { Brewer: `E2E-DVA-${run}`, Miner: `E2E-DVB-${run}` }
    for (const [name, symbol] of Object.entries(symbols)) {
      const price = await market.seedPrice({
        symbol,
        price: 50,
        currency: 'EUR',
        source: 'yahoo',
        fetchedAt: now,
        checkedAt: now,
      })
      await patchDoc(owner, 'prices', price, {
        dividendDay: dayBefore(20),
        ...(name === 'Brewer' ? { dividendAmount: 1.25 } : {}),
      })
      const holding = await createDoc(tenant.api, 'holdings', {
        name,
        kind: 'stock',
        valuation: 'price-feed',
        symbol,
        quantity: 12,
      })
      for (const [days, quantity] of [
        [200, 10],
        [5, 2],
      ] as const) {
        await createDoc(tenant.api, 'transactions', {
          holding,
          type: 'buy',
          date: dayBefore(days),
          quantity,
          amount: 40 * quantity,
          currency: 'EUR',
          changesHolding: false,
        })
      }
    }

    const page = await tenantPage(browser, tenant)
    await page.goto('/')
    await page.getByRole('link', { name: '2 dividends to record' }).click()
    const toRecord = page.getByRole('region', { name: 'Dividends to record' })
    await expect(toRecord.getByRole('listitem')).toHaveCount(2)
    await expect(toRecord).toContainText('when you held 10 at 1.25 EUR each')
    await expect(toRecord).toContainText('The amount is not known.')

    await page.getByRole('button', { name: 'Hide amounts' }).click()
    await expect(toRecord).toContainText('at 1.25 EUR each')
    await expect(toRecord).not.toContainText('held 10')
    await page.getByRole('button', { name: 'Show amounts' }).click()

    await toRecord.getByRole('button', { name: 'Skip the dividend of Miner' }).click()
    await expect(toRecord.getByRole('listitem')).toHaveCount(1)

    await toRecord.getByRole('link', { name: 'Record the dividend of Brewer' }).click()
    await expect(page.getByLabel('Type')).toHaveValue('dividend')
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('12.5')
    await page.getByLabel('Amount', { exact: true }).fill('11.25')
    await page.getByRole('button', { name: 'Record transaction' }).click()
    await expect(page).toHaveURL(/\/holdings\/\d+\/transactions\?saved=added/u)
    await expect(page.getByRole('table')).toContainText('11.25')
    await expect(toRecord).toHaveCount(0)

    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Net worth' })).toBeVisible()
    await expect(page.getByRole('link', { name: /to record/u })).toHaveCount(0)
    await page.context().close()
  } finally {
    await runTeardown([
      async () => {
        if (tenant !== undefined) {
          await destroyTenant(owner, tenant)
        }
      },
      () => market.cleanup(),
      () => owner.dispose(),
    ])
  }
})
