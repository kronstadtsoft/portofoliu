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

const day = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10)

test('a member sees what the holdings may bring in a year', async ({ browser, playwright }) => {
  const owner = await ownerContext(playwright)
  const market = createMarketFixtures(owner)
  let tenant: Tenant | undefined
  try {
    const run = String(Date.now())
    tenant = await createTenant(playwright, owner, 'expected-income', run)
    const now = new Date().toISOString()
    const symbols = { pays: `P${run.slice(-9)}`, unread: `Q${run.slice(-9)}` }
    for (const symbol of Object.values(symbols)) {
      await market.seedPrice({
        symbol,
        price: 50,
        currency: 'EUR',
        source: 'yahoo',
        fetchedAt: now,
        checkedAt: now,
      })
    }
    const rails = await createDoc(tenant.api, 'holdings', {
      name: 'Rail company',
      kind: 'stock',
      valuation: 'price-feed',
      symbol: symbols.pays,
      quantity: 100,
      costBasis: { amount: 2500, currency: 'EUR' },
    })
    const page = await tenantPage(browser, tenant)
    const shown = page.getByRole('region', { name: 'Expected income' })
    await page.goto('/transactions')
    await expect(page.getByText('No transactions yet')).toBeVisible()
    await expect(shown).toContainText('There is nothing to estimate from yet.')
    await expect(shown).toContainText('1 holding is not in these figures')

    await market.seed('price-history', {
      symbol: symbols.pays,
      currency: 'EUR',
      days: { [day(1)]: 50 },
      payouts: { [day(560)]: 5, [day(230)]: 0.75, [day(50)]: 1.25 },
    })
    await createDoc(tenant.api, 'holdings', {
      name: 'New company',
      kind: 'stock',
      valuation: 'price-feed',
      symbol: symbols.unread,
      quantity: 1,
    })
    const bond = await createDoc(tenant.api, 'holdings', {
      name: 'Savings bond',
      kind: 'bond',
      valuation: 'manual',
      quantity: 1,
      costBasis: { amount: 1000, currency: 'EUR' },
      manualValue: { amount: 1000, currency: 'EUR' },
    })
    await createDoc(tenant.api, 'transactions', {
      holding: bond,
      type: 'interest',
      date: day(90),
      amount: 60,
      currency: 'EUR',
      changesHolding: false,
    })
    await page.reload()
    const table = shown.getByRole('table', { name: 'Expected income by holding' })
    const rail = table.getByRole('row', { name: /Rail company/u })
    await expect(rail).toContainText('2 dividends, 2 EUR a unit')
    await expect(rail).toContainText('4.0%')
    await expect(rail).toContainText('8.0%')
    await expect(rail).toContainText('200.00')
    await expect(table.getByRole('row', { name: /Savings bond/u })).toContainText('6.0%')
    await expect(table.getByRole('row', { name: /All that pay/u })).toContainText('260.00')
    await expect(
      shown.getByRole('table', { name: 'Expected income by month' }).getByRole('row'),
    ).toHaveCount(4)
    await shown.getByText('1 holding is not in these figures').click()
    await expect(shown.getByRole('link', { name: 'New company' })).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('desktop.png'), fullPage: true })

    await page.setViewportSize({ width: 375, height: 800 })
    const spill = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(spill).toBe(0)
    await page.screenshot({ path: test.info().outputPath('phone.png'), fullPage: true })

    // The same share in a second account, and then one announced day for both.
    await createDoc(tenant.api, 'holdings', {
      name: 'Rail company, second account',
      kind: 'stock',
      valuation: 'price-feed',
      symbol: symbols.pays,
      quantity: 10,
    })
    const estimates = page.getByRole('region', { name: 'Expected dividends' }).getByRole('listitem')
    await page.goto('/calendar')
    await expect(estimates).toHaveCount(4)
    await expect(estimates.first()).toContainText('75.00')
    await createDoc(tenant.api, 'events', {
      title: 'Rail company ex-dividend',
      type: 'ex-dividend',
      date: `${day(-150)}T00:00:00.000Z`,
      holding: rails,
    })
    await page.reload()
    await expect(estimates).toHaveCount(2)
    await expect(estimates.first()).toContainText('125.00')
    await page.goto('/calendar?type=earnings')
    await expect(estimates).toHaveCount(0)
    await page.context().close()
  } finally {
    await runTeardown([
      ...(tenant === undefined ? [] : [() => destroyTenant(owner, tenant as Tenant)]),
      () => market.cleanup(),
      () => owner.dispose(),
    ])
  }
})
