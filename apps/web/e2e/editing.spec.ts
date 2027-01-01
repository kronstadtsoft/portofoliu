import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import {
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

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

const here = (): Page => world().page

test.describe.configure({ mode: 'serial' })

test.describe('editing the ledger in the app', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'edit', String(Date.now()))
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

  test('an empty dashboard offers a first position without demanding an account', async () => {
    const page = here()
    await page.goto('/')
    await expect(page.getByText('Start your ledger')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Add a holding' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'Holdings', level: 2, exact: true }),
    ).toHaveCount(0)
  })

  test('a brand-new tenant with no accounts can still open the holding form', async () => {
    const page = here()
    await page.goto('/holdings/new')
    await expect(page).toHaveURL('/holdings/new')
    await expect(page.getByLabel('Account')).toHaveValue('')
    await expect(page.getByLabel('Account').locator('option')).toHaveText(['Held directly'])
  })

  test('the first account is created from the ledger', async () => {
    const page = here()
    await page.goto('/')
    await page.getByRole('link', { name: 'Create an account' }).click()
    await expect(page).toHaveURL('/accounts/new')

    await page.getByLabel('Name').fill('Scratch Broker')
    await page.getByLabel('Type').selectOption('broker')
    await page.getByLabel('Currency').selectOption('EUR')
    await page.getByLabel('Institution').fill('Scratch Bank plc')
    await page.getByRole('button', { name: 'Create account' }).click()

    await expect(page.getByText('Added Scratch Broker.')).toBeVisible()

    await page.goto('/holdings/new')
    await expect(page.getByLabel('Account')).toHaveValue(/\d+/)
  })

  test('a price-feed holding lands on the ledger and says its price is coming', async () => {
    const page = here()
    await page.goto('/holdings/new')
    await page.getByLabel('Name').fill('Vanguard FTSE All-World')
    await page.getByLabel('Kind').selectOption('etf')
    await expect(page.getByRole('radio', { name: 'Priced by feed' })).toBeChecked()
    await page.getByLabel('Symbol').fill('VWRA.L')
    await page.locator('#feedQuantity').fill('12')
    await page.getByRole('button', { name: 'Add holding' }).click()

    await expect(page).toHaveURL(/\/holdings\?saved=added&id=\d+/)
    await expect(page.getByText('Added Vanguard FTSE All-World. Price on its way.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Vanguard FTSE All-World' })).toBeVisible()
  })

  test('a listing found by its ISIN fills in the form', async () => {
    const page = here()
    const asked: string[] = []
    await page.route('**/holdings/find?*', async (route) => {
      asked.push(new URL(route.request().url()).searchParams.get('q') ?? '')
      await route.fulfill({
        json: {
          matches: [
            { symbol: 'SXR8.DE', name: 'iShares Core S&P 500', kind: 'etf', exchange: 'XETRA' },
            { symbol: 'CSPX.L', name: 'iShares Core S&P 500', kind: 'etf', exchange: 'London' },
          ],
        },
      })
    })
    await page.goto('/holdings/new')
    await page.getByLabel('Kind').selectOption('cash')
    const search = page.getByLabel('Find a share or fund')
    await search.fill('IE00B5BMR087')
    await search.press('Enter')
    await expect(page).toHaveURL('/holdings/new')
    await page.getByRole('button', { name: /London.*CSPX\.L/ }).click()

    expect(asked).toEqual(['IE00B5BMR087'])
    await expect(search).toBeFocused()
    await expect(page.getByLabel('Name')).toHaveValue('iShares Core S&P 500')
    await expect(page.getByLabel('Kind')).toHaveValue('etf')
    await expect(page.getByRole('radio', { name: 'Priced by feed' })).toBeChecked()
    await expect(page.getByLabel('Symbol')).toHaveValue('CSPX.L')
    // Outside the account, whose holdings a later test counts.
    await page.getByLabel('Account').selectOption('Held directly')
    await page.locator('#feedQuantity').fill('3')
    await page.getByRole('button', { name: 'Add holding' }).click()
    await expect(page.getByText('Added iShares Core S&P 500.')).toBeVisible()
  })

  test('the manual branch stores a figure entered by hand', async () => {
    const page = here()
    await page.goto('/holdings/new')
    await page.getByLabel('Name').fill('Emergency cash')
    await page.getByLabel('Kind').selectOption('cash')
    await expect(page.getByRole('radio', { name: 'Valued by hand' })).toBeChecked()
    await page.getByLabel('Current value', { exact: true }).fill('2500')
    await page.getByLabel('Current value currency').selectOption('EUR')
    await page.getByRole('button', { name: 'Add holding' }).click()

    await expect(page.getByText('Added Emergency cash.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Emergency cash' })).toBeVisible()
    await expect(page.getByText('2,500.00').first()).toBeVisible()
  })

  test('the dashboard leaves onboarding behind once a position exists', async () => {
    const page = here()
    await page.goto('/')
    await expect(page.getByText('Start your ledger')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Add holding' })).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'Holdings', level: 2, exact: true }),
    ).toBeVisible()
  })

  test('a position closes into the closed section and reopens from it', async () => {
    const page = here()
    await page.goto('/holdings')
    await page.getByRole('link', { name: 'Emergency cash' }).click()
    await expect(page).toHaveURL(/\/holdings\/\d+\/edit/)

    await page.getByLabel('Closed on').fill('2026-07-01')
    await page.getByRole('button', { name: 'Close holding' }).click()

    await expect(page.getByText(/^Closed Emergency cash\./)).toBeVisible()
    await expect(page.getByText(/^Closed · 1 holding$/)).toBeVisible()

    await page.getByText(/^Closed ·/).click()
    await page.getByRole('button', { name: 'Reopen' }).click()

    await expect(page.getByText('Reopened Emergency cash.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Emergency cash' })).toBeVisible()
  })

  test('an empty account can be deleted, behind a second confirmation', async () => {
    const page = here()
    await page.goto('/accounts/new')
    await page.getByLabel('Name').fill('Spare Account')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByText('Added Spare Account.')).toBeVisible()

    await page
      .getByRole('row', { name: /Spare Account/ })
      .getByRole('link', { name: 'Edit' })
      .click()
    await page.getByText('Delete this account').click()
    await page.getByRole('button', { name: 'Yes, delete it' }).click()

    await expect(page.getByText('Deleted the account.')).toBeVisible()
    await expect(page.getByText('Spare Account')).toHaveCount(0)
  })

  test('archiving an account closes the positions it holds, and says delete releases them instead', async () => {
    const page = here()
    await page.goto('/accounts')
    await page
      .getByRole('row', { name: /Scratch Broker/ })
      .getByRole('link', { name: 'Edit' })
      .click()

    await page.getByText('Delete this account').click()
    await expect(
      page.getByText(/Deleting the account releases (it|them) to “held directly”/),
    ).toBeVisible()

    await page.getByLabel('Archive this account').check()
    await page.getByRole('button', { name: 'Save account' }).click()

    await expect(page.getByText('Updated Scratch Broker.')).toBeVisible()
    await expect(page.getByText(/^Archived · 1 account$/)).toBeVisible()

    await page.goto('/holdings')
    await expect(page.getByText(/^Closed · 2 holdings$/)).toBeVisible()
    await expect(page.getByText(/^Archived accounts ·/)).toHaveCount(0)
  })
})
