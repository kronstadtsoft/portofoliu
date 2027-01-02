import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

const LIST = [
  'Extras de cont',
  'Denumire;Simbol;Cantitate;Preț mediu;Valoare;Monedă',
  'Numerar;;;;1.250,50;RON',
  'Apartament;;1;;90.000;EUR',
  'Aur;;2,5;300;;EUR',
  'Total;;;;91.250,50;',
].join('\n')

const row = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('checkbox', { name: `Import ${name}` }) })

test('a member imports a list from a file, fixes a row and sees it in Holdings', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'csv', String(Date.now()))
    const account = await createDoc(tenant.api, 'accounts', {
      name: 'Banca',
      type: 'bank',
      currency: 'RON',
    })
    await createDoc(tenant.api, 'holdings', {
      name: 'Numerar',
      account,
      kind: 'cash',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 1000, currency: 'RON' },
    })
    const page = await tenantPage(browser, tenant)
    await page.goto('/holdings')
    await page.getByRole('link', { name: 'Import' }).click()
    await expect(page.getByRole('combobox', { name: 'Account' })).toHaveValue(String(account))

    await page.getByRole('button', { name: 'Check the list' }).click()
    await expect(page.getByRole('alert')).toContainText('Choose a file or paste a list')

    await page
      .getByLabel('Excel, CSV or PDF file')
      .setInputFiles({ name: 'extras.csv', mimeType: 'text/csv', buffer: Buffer.from(LIST) })
    await page.getByRole('button', { name: 'Check the list' }).click()

    await expect(row(page, 'Numerar')).toContainText('1,000.00')
    await expect(row(page, 'Numerar')).toContainText('1,250.50')
    await expect(row(page, 'Apartament')).toContainText('90,000.00')
    await expect(row(page, 'Aur')).toContainText('needs a value')
    await expect(row(page, 'Total').getByRole('checkbox')).not.toBeChecked()
    await expect(row(page, 'Total')).toContainText('Left out')
    await expect(page.getByRole('status')).toContainText(
      '1 new holding, 1 change, 1 row to fix or leave out.',
    )

    // Every column has to fit a phone, since a list that is cut off hides the amounts.
    await page.setViewportSize({ width: 360, height: 800 })
    await expect
      .poll(() =>
        page
          .getByRole('table', { name: 'Rows in the list' })
          .evaluate((table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0)),
      )
      .toBeLessThanOrEqual(1)
    await page.setViewportSize({ width: 1280, height: 900 })

    // A change made after the check is checked before it is saved.
    await row(page, 'Apartament').getByRole('checkbox').uncheck()
    await page.getByRole('button', { name: 'Save 2 holdings' }).click()
    await expect(page.getByText('This save stopped before it began')).toBeVisible()
    await expect(row(page, 'Apartament')).toContainText('Left out')
    await row(page, 'Apartament').getByRole('checkbox').check()
    await row(page, 'Aur').getByRole('checkbox').uncheck()
    await page.getByRole('button', { name: 'Check again' }).click()
    await expect(page.getByRole('status')).toContainText('1 new holding, 1 change.')
    await page.getByRole('button', { name: 'Save 2 holdings' }).click()

    await expect(page).toHaveURL('/holdings?imported=2')
    await expect(page.getByText('Imported 2 holdings.')).toBeVisible()
    await expect(page.getByText('Apartament')).toBeVisible()
    const held = await tenant.api.get('/api/holdings?depth=0&sort=name')
    expect(await held.json()).toMatchObject({
      docs: [
        { name: 'Apartament', account, manualValue: { amount: 90_000, currency: 'EUR' } },
        { name: 'Numerar', account, manualValue: { amount: 1250.5, currency: 'RON' } },
      ],
    })
    await page.context().close()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})

test('a member corrects the kind of a row, and a debt is taken for one', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'kinds', String(Date.now()))
    for (const name of ['Banca', 'Broker']) {
      await createDoc(tenant.api, 'accounts', { name, type: 'bank', currency: 'EUR' })
    }
    const page = await tenantPage(browser, tenant)
    await page.goto('/holdings/import')
    // With two accounts none is taken for granted, and nothing is read before one is picked.
    const account = page.getByRole('combobox', { name: 'Account' })
    await expect(account).toHaveValue('')
    await page.getByRole('button', { name: 'Check the list' }).click()
    await expect(account).toBeFocused()
    await account.selectOption('Held directly')
    await page
      .getByLabel('Or paste the list')
      .fill('Denumire;Tip;Valoare\nCasa;Împrumut;90000,50\nTeren;Altceva;1000,50')
    await page.getByRole('button', { name: 'Check the list' }).click()
    const kindOf = (name: string) => page.getByRole('combobox', { name: `Kind of ${name}` })
    await expect(kindOf('Casa')).toHaveValue('liability')
    await expect(row(page, 'Casa')).toContainText('New · Liability')
    await expect(kindOf('Teren')).toHaveValue('')

    await kindOf('Teren').selectOption('Real estate')
    await page.getByRole('button', { name: 'Check again' }).click()
    await expect(row(page, 'Teren')).toContainText('New · Real estate')
    await page.getByRole('button', { name: 'Save 2 holdings' }).click()
    await expect(page).toHaveURL('/holdings?imported=2')
    const held = await tenant.api.get('/api/holdings?depth=0&sort=name')
    expect(await held.json()).toMatchObject({
      docs: [
        { name: 'Casa', kind: 'liability' },
        { name: 'Teren', kind: 'real-estate' },
      ],
    })
    await page.context().close()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})

test('a pasted list asks for a symbol the price sources know, column by column', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'paste', String(Date.now()))
    const page = await tenantPage(browser, tenant)
    await page.goto('/holdings/import')
    await page
      .getByLabel('Or paste the list')
      .fill('Fund\tCode\tHeld\nWorld fund\tbad symbol\t3\nHouse\t\t1')
    await page.getByRole('button', { name: 'Check the list' }).click()

    await page.getByRole('combobox', { name: 'Name' }).selectOption('Fund')
    await page.getByRole('combobox', { name: 'Symbol', exact: true }).selectOption('Code')
    await page.getByRole('combobox', { name: 'Quantity' }).selectOption('Held')
    await page.getByRole('button', { name: 'Check again' }).click()
    await expect(row(page, 'World fund')).toContainText('No price source knows this symbol')
    await expect(row(page, 'House')).toContainText('needs a value')
    await expect(page.getByRole('button', { name: 'Save 0 holdings' })).toBeDisabled()

    await page.getByRole('textbox', { name: 'Symbol of World fund' }).fill('AAPL')
    await page.getByRole('button', { name: 'Check again' }).click()
    await expect(row(page, 'World fund')).toContainText('New')
    await expect(page.getByRole('button', { name: 'Save 1 holding' })).toBeEnabled()

    // 90.000 is ninety, or ninety thousand, and only the member knows which.
    await page.getByRole('link', { name: 'Start over' }).click()
    await page.getByLabel('Or paste the list').fill('Denumire;Valoare\nCasa;90.000')
    await page.getByRole('button', { name: 'Check the list' }).click()
    await expect(page.getByText('Some figures can be read two ways')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save 0 holdings' })).toBeDisabled()
    await page.getByRole('combobox', { name: 'Numbers look like' }).selectOption('1.234,56')
    await page.getByRole('button', { name: 'Check again' }).click()
    await expect(row(page, 'Casa')).toContainText('90,000.00')
    await expect(row(page, 'Casa')).toContainText('New · Other')

    // Older Western spreadsheets do not write UTF-8, and their pound sign is another byte.
    await page.getByRole('link', { name: 'Start over' }).click()
    await page.getByLabel('Excel, CSV or PDF file').setInputFiles({
      name: 'list.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Name,Value (£)\nCottage,1500.50', 'latin1'),
    })
    await page.getByRole('button', { name: 'Check the list' }).click()
    await expect(row(page, 'Cottage')).toContainText('1,500.50GBP')
    await page.context().close()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})
