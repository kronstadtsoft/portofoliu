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

/** Less than a year back, so that the return stays a plain one whenever this runs. */
const day = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10)

test('a member records trades and income and sees the return', async ({ browser, playwright }) => {
  const owner = await ownerContext(playwright)
  const market = createMarketFixtures(owner)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'transactions', String(Date.now()))
    const fund = await createDoc(tenant.api, 'holdings', {
      name: 'World fund',
      kind: 'fund',
      valuation: 'manual',
      quantity: 10,
      costBasis: { amount: 1000, currency: 'EUR' },
      manualValue: { amount: 1200, currency: 'EUR' },
    })
    const page = await tenantPage(browser, tenant)
    await page.goto(`/holdings/${fund}/edit`)
    await page.getByRole('link', { name: 'Transactions', exact: true }).click()
    await expect(page.getByText('No transactions yet')).toBeVisible()

    // A purchase the holding already counts leaves it as it is, and explains it whole.
    await page.getByRole('link', { name: 'Record transaction' }).click()
    await page.getByLabel('Date').fill(day(300))
    await page.getByLabel('Quantity').fill('10')
    await page.getByLabel('Amount', { exact: true }).fill('1000')
    await page.getByLabel('The holding already includes this').check()
    await page.getByRole('button', { name: 'Record transaction' }).click()
    await expect(page.getByText('Recorded the transaction.')).toBeVisible()
    const result = page.getByRole('region', { name: 'Return' })
    await expect(result).toContainText('+20.0%')

    // The index rose by half on the day of the purchase and today, so the same 1,000 made 500.
    await expect(page.getByText('The same money in an index')).toBeHidden()
    await market.seed('market-history', {
      series: 'all-world',
      days: { [day(303)]: 100, [day(1)]: 150 },
    })
    await page.reload()
    const indexes = page.getByRole('region', { name: 'The same money in an index' })
    await expect(indexes.getByRole('row', { name: /This holding/u })).toContainText('+200.00')
    await expect(indexes.getByRole('row', { name: /FTSE All-World/u })).toContainText('+500.00')
    await expect(indexes.getByRole('row')).toHaveCount(3)

    // The same for the whole portfolio, which names what it could not count.
    await createDoc(tenant.api, 'holdings', {
      name: 'Old bond',
      kind: 'bond',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 400, currency: 'EUR' },
    })
    await page.goto('/')
    await page.getByRole('link', { name: 'See what your investments returned' }).click()
    await expect(page.getByText('1 holding counted')).toBeVisible()
    await expect(result).toContainText('+20.0%')
    await expect(indexes.getByRole('row', { name: /Your investments/u })).toContainText('+200.00')
    await expect(indexes.getByRole('row', { name: /FTSE All-World/u })).toContainText('+500.00')
    await expect(page.getByRole('region', { name: 'Not counted' })).toContainText(
      'Old bondNo purchase recorded',
    )
    await page.getByRole('table', { name: 'Return by holding' }).getByRole('link').click()
    await expect(page).toHaveURL(new RegExp(`/holdings/${fund}/transactions$`, 'u'))

    // A sale of more than is held is refused, and the typed figures stay.
    await page.getByRole('link', { name: 'Record transaction' }).click()
    await page.getByLabel('Type').selectOption('sell')
    await page.getByLabel('Quantity').fill('40')
    await page.getByLabel('Amount', { exact: true }).fill('650')
    await page.getByRole('button', { name: 'Record transaction' }).click()
    await expect(page.getByRole('alert')).toContainText('more units than the holding has')
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('650')
    await page.getByLabel('Quantity').fill('5')
    await page.getByRole('button', { name: 'Record transaction' }).click()
    await expect(page.getByText('took it off the holding')).toBeVisible()
    await expect(page.getByText('was written before the last trade')).toBeVisible()
    await page.getByRole('button', { name: 'It is worth' }).click()
    await expect(page.getByText('was written before the last trade')).toBeHidden()
    await page.getByRole('link', { name: 'Edit holding' }).click()
    await expect(page.getByLabel('Cost basis', { exact: true })).toHaveValue('500')
    await page.getByLabel('Current value', { exact: true }).fill('600')
    await page.getByRole('button', { name: 'Save holding' }).click()
    await expect(page.getByText('Updated World fund.')).toBeVisible()
    await page.goto(`/holdings/${fund}/transactions`)
    await expect(result).toContainText('+250.00')
    await expect(result).toContainText('+150.00')

    // Income has no units.
    await page.getByRole('link', { name: 'Record transaction' }).click()
    await page.getByLabel('Type').selectOption('dividend')
    await expect(page.getByLabel('Quantity')).toBeHidden()
    await page.getByLabel('Amount', { exact: true }).fill('30')
    await page.getByLabel('Tax withheld').fill('4.5')
    await page.getByText('Notes', { exact: true }).first().click()
    await page.getByRole('textbox', { name: 'Notes' }).fill('Paid out by the broker '.repeat(6))
    await page.getByRole('button', { name: 'Record transaction' }).click()
    await expect(result).toContainText('30.00')

    await page.goto('/transactions')
    await expect(page.getByRole('table', { name: 'Income by year' })).toContainText(
      '4.50EUR30.00EUR',
    )
    const list = page.getByRole('table', { name: 'Transactions' })
    await expect(list.getByRole('row')).toHaveCount(4)
    await expect(list.getByRole('row', { name: /Dividend/u })).toContainText('tax 4.50')

    // A correction can take the tax out again.
    await list
      .getByRole('row', { name: /Dividend/u })
      .getByRole('link')
      .first()
      .click()
    await expect(page.getByLabel('Tax withheld')).toHaveValue('4.5')
    await page.getByLabel('Tax withheld').fill('')
    await page.getByRole('button', { name: 'Save transaction' }).click()
    await expect(page.getByText('Saved the transaction.')).toBeVisible()
    await page.goto('/transactions')
    await expect(list).not.toContainText('tax')
    await expect(page.getByRole('columnheader', { name: 'Tax withheld' })).toHaveCount(0)

    // The filters narrow the list, and together when there are several.
    const find = page.getByRole('search', { name: 'Find transactions' })
    await find.getByLabel('Holding or symbol').fill('wórld')
    await find.getByLabel('Type').selectOption('dividend')
    await find.getByRole('button', { name: 'Apply' }).click()
    await expect(page.getByText('1 transaction matches')).toBeVisible()
    await expect(list.getByRole('row')).toHaveCount(2)
    await find.getByLabel('To', { exact: true }).fill(day(200))
    await find.getByLabel('Type').selectOption('')
    await find.getByRole('button', { name: 'Apply' }).click()
    await expect(page.getByText('1 transaction matches')).toBeVisible()
    await expect(list.getByRole('row', { name: /Buy/u })).toBeVisible()
    await find.getByLabel('Holding or symbol').fill('nothing like it')
    await find.getByRole('button', { name: 'Apply' }).click()
    await expect(page.getByText('No transaction matches.')).toBeVisible()
    await find.getByRole('link', { name: 'Clear' }).click()
    await expect(list.getByRole('row')).toHaveCount(4)

    // Deleting an entry leaves the holding alone, and the return says why it is gone.
    await list.getByRole('row', { name: /Sell/u }).getByRole('link').first().click()
    await page.getByText('Delete this transaction').click()
    await page.getByRole('button', { name: 'Yes, delete it' }).click()
    await expect(page.getByText('The holding itself was not changed.')).toBeVisible()
    await expect(page.getByText('do not add up to the quantity')).toBeVisible()

    await page.setViewportSize({ width: 375, height: 800 })
    for (const path of [
      `/holdings/${fund}/transactions`,
      '/return',
      '/transactions',
      '/transactions/new',
    ]) {
      await page.goto(path)
      const spill = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(spill, path).toBe(0)
      // A table that scrolls sideways hides the amounts, and only then is it a region.
      await expect(page.getByRole('region', { name: 'Transactions', exact: true })).toHaveCount(0)
    }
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

test('a purchase in a second currency joins the cost and the return at the rate of its day', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  const market = createMarketFixtures(owner)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'currencies', String(Date.now()))
    const fund = await createDoc(tenant.api, 'holdings', {
      name: 'World fund',
      kind: 'fund',
      valuation: 'manual',
      quantity: 10,
      costBasis: { amount: 1000, currency: 'EUR' },
      manualValue: { amount: 1000, currency: 'EUR' },
    })
    const page = await tenantPage(browser, tenant)
    const record = async (daysAgo: number, units: string, amount: string, currency: string) => {
      await page.goto(`/transactions/new?holding=${fund}`)
      await page.getByLabel('Date').fill(day(daysAgo))
      await page.getByLabel('Quantity').fill(units)
      await page.getByLabel('Amount', { exact: true }).fill(amount)
      await page.getByLabel('Currency').selectOption(currency)
    }
    const save = page.getByRole('button', { name: 'Record transaction' })
    await record(300, '10', '1000', 'EUR')
    await page.getByLabel('The holding already includes this').check()
    await save.click()
    await expect(page.getByText('Recorded the transaction.')).toBeVisible()

    await record(100, '5', '600', 'USD')
    await save.click()
    await expect(page.getByRole('alert')).toContainText('no exchange rate is stored for that day')
    await market.seed('market-history', { series: 'EUR-USD', days: { [day(101)]: 1.2 } })
    await save.click()
    await expect(page.getByText('added it to the holding')).toBeVisible()
    await page.goto(`/holdings/${fund}/edit`)
    await expect(page.getByLabel('Cost basis', { exact: true })).toHaveValue('1500')
    await page.getByLabel('Current value', { exact: true }).fill('1800')
    await page.getByRole('button', { name: 'Save holding' }).click()
    await expect(page.getByText('Updated World fund.')).toBeVisible()

    await page.goto(`/holdings/${fund}/transactions`)
    const result = page.getByRole('region', { name: 'Return' })
    await expect(result).toContainText('+20.0%')
    await expect(result).toContainText('+300.00')
    await expect(result).toContainText('In EUR. Amounts in another currency are converted')
    await expect(page.getByRole('table', { name: 'Transactions' })).toContainText('600.00')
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
