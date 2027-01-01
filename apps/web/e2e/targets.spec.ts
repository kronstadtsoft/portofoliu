import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

test('a member sets targets, sees the distance from them and removes them', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'targets', String(Date.now()))
    for (const [name, kind, amount] of [
      ['World fund', 'fund', 750],
      ['Savings', 'cash', 250],
      ['Mortgage', 'liability', 400],
    ] as const) {
      await createDoc(tenant.api, 'holdings', {
        name,
        kind,
        valuation: 'manual',
        quantity: 1,
        manualValue: { amount, currency: 'EUR' },
      })
    }
    const page = await tenantPage(browser, tenant)
    await page.goto('/')
    await page.getByRole('link', { name: 'Set a target for each category' }).click()

    await page.getByLabel('Stocks and funds (%)').fill('60')
    await page.getByLabel('Bonds (%)').fill('30')
    await page.getByRole('button', { name: 'Save targets' }).click()
    await expect(page.getByText('The shares add up to 90%.')).toBeVisible()
    await expect(page.getByLabel('Bonds (%)')).toHaveValue('30')

    await page.getByLabel('Cash (%)').fill('10')
    await page.getByRole('button', { name: 'Save targets' }).click()
    await expect(page).toHaveURL('/')
    const distance = page.getByRole('table', { name: 'Distance from the targets' })
    await expect(distance.getByRole('row', { name: /Stocks and funds/u })).toContainText(
      '15.0 points over',
    )
    await expect(distance.getByRole('row', { name: /Bonds/u })).toContainText('30.0 points under')
    await expect(distance.getByRole('row', { name: /Cash/u })).toContainText('150')

    await page.getByRole('link', { name: 'Change targets' }).click()
    await expect(page.getByLabel('Cash (%)')).toHaveValue('10')
    await page.getByLabel('Tell me when a category').fill('60')
    await page.getByRole('button', { name: 'Save targets' }).click()
    await expect(page.getByText('Use a number from 1 to 50.').first()).toBeVisible()
    await page.getByLabel('Tell me when a category').fill('5')
    await page.getByRole('button', { name: 'Save targets' }).click()
    await expect(page).toHaveURL('/')
    // What the prices worker writes, which no alert of the member stands behind.
    await createDoc(owner, 'alert-events', {
      owner: tenant.id,
      firedAt: new Date().toISOString(),
      message: 'Stocks and funds: 15.0 points above the target of 60%',
    })
    await page.goto('/alerts')
    await expect(page.getByText('Alerts when a category is 5 points or more')).toBeVisible()
    await page.getByRole('link', { name: 'Manage the alert' }).click()
    await expect(page.getByLabel('Tell me when a category')).toHaveValue('5')
    await page.getByRole('button', { name: 'Remove the targets' }).click()
    await expect(page.getByRole('link', { name: 'Set a target for each category' })).toBeVisible()
    await page.context().close()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})
