import { fileURLToPath } from 'node:url'
import { expect, test } from './support/fixtures'
import {
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

// Three pages: 60 positions with names of several lines, then the transactions.
const STATEMENT = fileURLToPath(new URL('../test/fixtures/statement.pdf', import.meta.url))

test('a PDF statement is read in the browser and only its list is sent', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'pdf', String(Date.now()))
    const page = await tenantPage(browser, tenant)
    await page.goto('/holdings/import', { waitUntil: 'networkidle' })
    const file = page.getByLabel('Excel, CSV or PDF file')
    const box = page.getByLabel('Or paste the list')
    await file.setInputFiles({
      name: 'letter.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7'),
    })
    await expect(page.getByText('That PDF cannot be read.')).toBeVisible()

    await file.setInputFiles(STATEMENT)
    await expect(page.getByText('Found 60 rows in the PDF.')).toBeVisible()
    await expect(box).toHaveValue(
      /^Denumire\tSimbol\tCantitate\tPreț mediu\tValoare de piață\tMonedă\n/u,
    )
    await box.fill((await box.inputValue()).split('\n').slice(0, 4).join('\n'))
    const sent = page.waitForRequest((request) => request.method() === 'POST')
    await page.getByRole('button', { name: 'Check the list' }).click()
    expect((await sent).postData() ?? '').not.toContain('%PDF')
    await expect(
      page.getByRole('checkbox', { name: /^Import Banca Transilvania SA/u }),
    ).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: 'Banca Transilvania SA' })).toContainText(
      '2,000.5',
    )

    await page.goto('/transactions/import', { waitUntil: 'networkidle' })
    await file.setInputFiles(STATEMENT)
    await expect(page.getByText('Found 8 rows in the PDF.')).toBeVisible()
    await page.getByRole('button', { name: 'Check the list' }).click()
    // What the list buys can be added with its trades. What it only sells cannot.
    await expect(page.getByText('4 new transactions, 4 rows without a holding')).toBeVisible()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})
