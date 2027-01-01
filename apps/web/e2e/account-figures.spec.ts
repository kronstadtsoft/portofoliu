import { expect, test } from './support/fixtures'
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

test('a member sees what each account is worth and what it returned', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'account-figures', String(Date.now()))
    const { api } = tenant
    const broker = await createDoc(api, 'accounts', {
      name: 'Broker',
      type: 'broker',
      currency: 'EUR',
    })
    const bank = await createDoc(api, 'accounts', { name: 'Bank', type: 'bank', currency: 'EUR' })
    await createDoc(api, 'accounts', { name: 'Empty', type: 'other', currency: 'EUR' })
    const byHand = (name: string, amount: number, rest: object) =>
      createDoc(api, 'holdings', {
        name,
        kind: 'other',
        valuation: 'manual',
        quantity: 1,
        manualValue: { amount, currency: 'EUR' },
        ...rest,
      })
    const fund = await byHand('Closed-end fund', 1500, { account: broker })
    await byHand('Savings', 700, { account: bank, kind: 'cash' })
    await byHand('Card debt', 200, { account: bank, kind: 'liability' })
    const painting = await byHand('Painting', 1000, {})
    for (const [holding, amount] of [
      [fund, 1000],
      [painting, 2000],
    ] as const) {
      await createDoc(api, 'transactions', {
        holding,
        type: 'buy',
        date: day(100),
        quantity: 1,
        amount,
        currency: 'EUR',
        changesHolding: false,
      })
    }

    const page = await tenantPage(browser, tenant)
    await page.goto('/accounts')
    const row = (name: string) => page.getByRole('row').filter({ hasText: name })
    await expect(row('Broker')).toContainText('1,500')
    await expect(row('Bank')).toContainText('500')
    await expect(row('Held directly')).toContainText('1,000')

    await page.getByRole('link', { name: 'Broker' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Broker' })).toBeVisible()
    const figures = page.getByRole('region', { name: 'Figures of this account' })
    await expect(figures).toContainText('46.9% of everything you own.')
    await expect(figures).toContainText('+50.0%')
    await expect(figures).toContainText('+500.00')
    await expect(page.getByRole('table')).not.toContainText('Painting')

    await page.getByRole('link', { name: 'Return over time, by holding' }).click()
    await expect(page).toHaveURL(new RegExp(`/return\\?account=${broker}$`))
    const choices = page.getByRole('navigation', { name: 'Account' })
    await expect(choices.getByRole('link')).toHaveText(['All accounts', 'Broker', 'Held directly'])
    const byHolding = page.getByRole('region', { name: 'By holding' })
    await expect(byHolding).toContainText('Closed-end fund')
    await expect(byHolding).not.toContainText('Painting')
    await choices.getByRole('link', { name: 'Held directly' }).click()
    await expect(byHolding).toContainText('Painting')
    await expect(page.getByRole('region', { name: 'Return', exact: true })).toContainText('−50.0%')
    await choices.getByRole('link', { name: 'All accounts' }).click()
    await expect(byHolding.getByRole('row')).toHaveCount(3)

    await page.goto(`/accounts/${bank}`)
    await expect(figures).toContainText('Less what you owe here')
    await expect(figures).not.toContainText('Return')
    await page.goto(`/return?account=${bank}`)
    await expect(page).toHaveURL(/\/return$/)
    await page.goto('/accounts/direct')
    await expect(page.getByRole('table')).toContainText('Painting')
    expect((await page.goto('/accounts/999999'))?.status()).toBe(404)

    await page.goto('/holdings')
    await page.getByRole('link', { name: 'Bank', exact: true }).first().click()
    await expect(page).toHaveURL(new RegExp(`/accounts/${bank}$`))
    await page.context().close()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})
