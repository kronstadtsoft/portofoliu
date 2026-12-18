import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'
import { fieldError, openGroupTitles } from './support/views'

// By role: a client navigation changes the URL a frame before the form renders, and a label
// lookup can land on the outgoing page, where no select answers toHaveValue.
const accountPicker = (page: Page) => page.getByRole('combobox', { name: 'Account', exact: true })

interface World {
  readonly owner: APIRequestContext
  readonly tenant: Tenant
  readonly page: Page
  readonly accountName: string
  readonly accountId: number
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the held-directly tenant was never created')
  }
  return built
}

test.describe.configure({ mode: 'serial' })

test.describe('holdings held directly, outside any account', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'direct', String(Date.now()))
    const accountName = `${tenant.marker} broker`
    const account = await createDoc(tenant.api, 'accounts', {
      name: accountName,
      type: 'broker',
      currency: 'EUR',
    })
    await createDoc(tenant.api, 'holdings', {
      name: `${tenant.marker} brokered cash`,
      account,
      kind: 'cash',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 1000, currency: 'EUR' },
    })
    built = {
      owner,
      tenant,
      page: await tenantPage(browser, tenant),
      accountName,
      accountId: account,
    }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    await built.page.context().close()
    await destroyTenant(built.owner, built.tenant)
    await built.owner.dispose()
  })

  test('the account picker pins held directly ahead of the real accounts', async () => {
    const { page, accountName } = world()
    await page.goto('/holdings/new')
    await expect(accountPicker(page).locator('option')).toHaveText(['Held directly', accountName])
    await expect(accountPicker(page)).toHaveValue(/\d+/)
  })

  test('picking real estate defaults the picker to held directly', async () => {
    const { page } = world()
    await page.goto('/holdings/new')
    await page.getByLabel('Kind').selectOption('real-estate')
    await expect(accountPicker(page)).toHaveValue('')
  })

  test('an account picked by hand survives a later change of kind', async () => {
    const { page, accountName, accountId } = world()
    await page.goto('/holdings/new')
    await accountPicker(page).selectOption({ label: accountName })
    await page.getByLabel('Kind').selectOption('real-estate')
    await expect(accountPicker(page)).toHaveValue(String(accountId))
  })

  test('a held-directly pick survives a submit the CMS refuses', async () => {
    const { page } = world()
    await page.goto('/holdings/new')
    await page.getByLabel('Kind').selectOption('etf')
    await accountPicker(page).selectOption({ label: 'Held directly' })
    await page.getByLabel('Name').fill('Latch check ETF')
    await page.getByRole('textbox', { name: 'Quantity' }).fill('1')
    await expect(page.getByRole('radio', { name: 'Priced by feed' })).toBeChecked()
    await page.getByRole('button', { name: 'Add holding' }).click()

    await expect(fieldError(page, 'A price-feed holding needs a symbol.')).toBeVisible()
    await expect(accountPicker(page)).toHaveValue('')
  })

  test('a real-estate holding saves with no account at all', async () => {
    const { page } = world()
    await page.goto('/holdings/new')
    await page.getByLabel('Name').fill('Apartament Brasov')
    await page.getByLabel('Kind').selectOption('real-estate')
    await expect(accountPicker(page)).toHaveValue('')
    await page.getByLabel('Current value', { exact: true }).fill('120000')
    await page.getByLabel('Current value currency').selectOption('EUR')
    await page.getByRole('button', { name: 'Add holding' }).click()

    await expect(page.getByText('Added Apartament Brasov.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Apartament Brasov' })).toBeVisible()
  })

  test('it groups under Held directly, and that group sits after the accounts', async () => {
    const { page, accountName } = world()
    await page.goto('/holdings?group=account')
    expect(await openGroupTitles(page).allInnerTexts()).toEqual([accountName, 'Held directly'])
  })

  test('the holding moves into a real account and back out again', async () => {
    const { page, accountName } = world()
    await page.goto('/holdings')
    await page.getByRole('link', { name: 'Apartament Brasov' }).click()
    await expect(page).toHaveURL(/\/holdings\/\d+\/edit/)
    await expect(accountPicker(page)).toHaveValue('')

    await accountPicker(page).selectOption({ label: accountName })
    await page.getByRole('button', { name: 'Save holding' }).click()
    await expect(page.getByText('Updated Apartament Brasov.')).toBeVisible()
    expect(await openGroupTitles(page).allInnerTexts()).toEqual([accountName])

    await page.getByRole('link', { name: 'Apartament Brasov' }).click()
    await expect(page).toHaveURL(/\/holdings\/\d+\/edit/)
    await expect(accountPicker(page)).toHaveValue(/\d+/)
    await accountPicker(page).selectOption({ label: 'Held directly' })
    await page.getByRole('button', { name: 'Save holding' }).click()
    await expect(page.getByText('Updated Apartament Brasov.')).toBeVisible()
    expect(await openGroupTitles(page).allInnerTexts()).toEqual([accountName, 'Held directly'])
  })
})
