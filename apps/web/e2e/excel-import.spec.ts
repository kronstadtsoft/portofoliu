import { fileURLToPath } from 'node:url'
import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

// One file as brokers send it: a summary, the positions, the history and a hidden sheet.
const WORKBOOK = fileURLToPath(new URL('../test/fixtures/broker.xlsx', import.meta.url))

test('one Excel file gives each import its own sheet', async ({ browser, playwright }) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'excel', String(Date.now()))
    await createDoc(tenant.api, 'holdings', {
      name: 'Rail & Sons',
      symbol: 'AAPL',
      kind: 'stock',
      valuation: 'price-feed',
      quantity: 1,
    })
    const page = await tenantPage(browser, tenant)
    await page.goto('/holdings/import')
    const sheet = page.getByLabel('Sheet of the file')
    const check = page.getByRole('button', { name: 'Check the list' })
    await page.getByLabel('Excel, CSV or PDF file').setInputFiles(WORKBOOK)
    await check.click()
    const positions = page.getByRole('row')
    await expect(positions.filter({ hasText: 'World fund' })).toContainText('12.345')
    await expect(positions.filter({ hasText: 'Ștefan Bank' })).toContainText('1,200')
    await expect(page.getByText('Some figures can be read two ways')).toBeHidden()
    await expect(page.getByText('Hidden')).toBeHidden()
    await expect(sheet).toHaveValue('Open positions')

    await page.goto('/transactions/import')
    await page.getByLabel('Excel, CSV or PDF file').setInputFiles(WORKBOOK)
    await check.click()
    await expect(sheet).toHaveValue('History')
    await expect(page.getByText('3 new transactions')).toBeVisible()

    // The member picks another sheet of the same file, and then the first one again.
    const other = page.getByRole('button', { name: 'Read this sheet' })
    await expect(other).toBeDisabled()
    await sheet.selectOption('Open positions')
    await other.click()
    await expect(page.getByText('3 new transactions')).toBeHidden()
    await expect(sheet).toHaveValue('Open positions')
    // The next check sends only the text, and the choice stays.
    await page.getByRole('button', { name: /^Check (again|the list)$/u }).click()
    await expect(page.getByRole('button', { name: 'Working…' })).toHaveCount(0)
    await expect(sheet).toHaveValue('Open positions')
    await sheet.selectOption('History')
    await other.click()
    await expect(page.getByText('3 new transactions')).toBeVisible()
    await expect(page.getByText('Some dates can be read two ways')).toBeHidden()
    await page.getByRole('button', { name: 'Save 3 transactions' }).click()
    await expect(page.getByText('Imported 3 transactions.')).toBeVisible()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})
