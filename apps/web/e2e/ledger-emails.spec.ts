import { expect, test } from './support/fixtures'
import {
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

test('the emails about the ledger are off until the member switches them on', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'ledger-emails', String(Date.now()))
    const { api } = tenant
    const kept = async () => {
      const row = (await (await api.get('/api/user-settings/mine')).json()) as Record<
        string,
        unknown
      >
      return [row['summaryEmail'], row['driftEmail'], row['emailLanguage']]
    }
    expect(await kept()).toEqual([null, false, null])
    const page = await tenantPage(browser, tenant)

    await page.goto('/targets?lang=ro', { waitUntil: 'networkidle' })
    await page.getByLabel('Acțiuni și fonduri (%)').fill('60')
    await page.getByLabel('Numerar (%)').fill('40')
    await page.getByLabel('Trimite-mi și un email').check()
    await page.getByRole('button', { name: 'Salvează țintele' }).click()
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByLabel('Trimite-mi și un email')).toBeChecked()
    await page.getByLabel('Anunță-mă când o categorie').fill('5')
    await page.getByRole('button', { name: 'Salvează țintele' }).click()
    await expect.poll(kept).toEqual([null, true, 'ro'])

    await page.goto('/settings?lang=en', { waitUntil: 'networkidle' })
    const summary = page.getByLabel('Send me a summary by email')
    await expect(summary).toHaveValue('')
    await summary.selectOption('Every week')
    await page.getByRole('button', { name: 'Save valuation settings' }).click()
    await expect.poll(kept).toEqual(['weekly', true, 'ro'])
    await page.reload({ waitUntil: 'networkidle' })
    await summary.selectOption('Never')
    await page.getByRole('button', { name: 'Save valuation settings' }).click()
    await expect.poll(kept).toEqual([null, true, 'ro'])

    await page.goto('/targets', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Remove the targets' }).click()
    await expect.poll(kept).toEqual([null, false, 'ro'])
    await page.context().close()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})
