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

test('one Excel file gives each import its own sheet, and other files are refused by name', async ({
  browser,
  playwright,
}) => {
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
    const check = page.getByRole('button', { name: 'Check the list' })
    await page.getByLabel('Excel or CSV file').setInputFiles({
      name: 'statement.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7'),
    })
    await check.click()
    await expect(page.getByRole('alert')).toContainText('A PDF cannot be read here')

    await page.getByLabel('Excel or CSV file').setInputFiles(WORKBOOK)
    await check.click()
    const positions = page.getByRole('row')
    await expect(positions.filter({ hasText: 'World fund' })).toContainText('12.345')
    await expect(positions.filter({ hasText: 'Ștefan Bank' })).toContainText('1,200')
    await expect(page.getByText('Some figures can be read two ways')).toBeHidden()
    await expect(page.getByText('Hidden')).toBeHidden()
    await expect(page.getByText('Read from the sheet “Open positions”')).toBeVisible()

    await page.goto('/transactions/import')
    await page.getByLabel('Excel or CSV file').setInputFiles(WORKBOOK)
    await check.click()
    await expect(page.getByText('Read from the sheet “History”')).toBeVisible()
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
