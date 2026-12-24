import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

test('a member records trades and income and sees the return', async ({ browser, playwright }) => {
  const owner = await ownerContext(playwright)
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
    await page.getByLabel('Date').fill('2026-01-05')
    await page.getByLabel('Quantity').fill('10')
    await page.getByLabel('Amount', { exact: true }).fill('1000')
    await page.getByLabel('The holding already includes this').check()
    await page.getByRole('button', { name: 'Record transaction' }).click()
    await expect(page.getByText('Recorded the transaction.')).toBeVisible()
    const result = page.getByRole('region', { name: 'Return' })
    await expect(result).toContainText('+20.0%')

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
    await page.getByText('Notes', { exact: true }).first().click()
    await page.getByRole('textbox', { name: 'Notes' }).fill('Paid out by the broker '.repeat(6))
    await page.getByRole('button', { name: 'Record transaction' }).click()
    await expect(result).toContainText('30.00')

    await page.goto('/transactions')
    await expect(page.getByRole('table', { name: 'Income by year' })).toContainText('30.00')
    const list = page.getByRole('table', { name: 'Transactions' })
    await expect(list.getByRole('row')).toHaveCount(4)

    // Deleting an entry leaves the holding alone, and the return says why it is gone.
    await list.getByRole('row', { name: /Sell/u }).getByRole('link').first().click()
    await page.getByText('Delete this transaction').click()
    await page.getByRole('button', { name: 'Yes, delete it' }).click()
    await expect(page.getByText('The holding itself was not changed.')).toBeVisible()
    await expect(page.getByText('do not add up to the quantity')).toBeVisible()

    await page.setViewportSize({ width: 375, height: 800 })
    for (const path of [`/holdings/${fund}/transactions`, '/transactions', '/transactions/new']) {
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
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})
