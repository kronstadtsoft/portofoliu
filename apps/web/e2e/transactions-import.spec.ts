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
  'Data tranzacției;Tip;Denumire;Cantitate;Preț;Suma;Monedă',
  '03/04/2025;Cumpărare;Fond;6;100,00;600,00;EUR',
  '05/06/2025;Cumpărare;Fond;5;100,00;500,00;EUR',
  '07/08/2025;Vânzare;Fond;1;120,00;120,00;EUR',
  '07/08/2025;Dividend;Altceva;;;3,00;EUR',
  '02/01/2025;Depunere;;;;2.000,00;EUR',
].join('\n')

test('a member imports past transactions and sees the return, and a second import adds nothing', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'history', String(Date.now()))
    const fund = await createDoc(tenant.api, 'holdings', {
      name: 'Fond',
      kind: 'fund',
      valuation: 'manual',
      quantity: 10,
      manualValue: { amount: 1300, currency: 'EUR' },
    })
    const page = await tenantPage(browser, tenant)
    await page.goto('/transactions')
    await page.getByRole('link', { name: 'Import from a file' }).click()
    await page.getByRole('button', { name: 'Check the list' }).click()
    await expect(page.getByRole('alert')).toContainText('Choose a file or paste a list')

    await page
      .getByLabel('Excel, CSV or PDF file')
      .setInputFiles({ name: 'istoric.csv', mimeType: 'text/csv', buffer: Buffer.from(LIST) })
    await page.getByRole('button', { name: 'Check the list' }).click()

    // Every date here can be read two ways, so nothing is offered until the member says which.
    await expect(page.getByText('Some dates can be read two ways')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save 0 transactions' })).toBeDisabled()
    await page.getByLabel('Dates look like').selectOption('day-first')
    await page.getByRole('button', { name: 'Check again' }).click()

    const outlook = page.getByRole('region', { name: 'After the import' })
    await expect(outlook).toContainText('The trades add up. Return +')
    await expect(page.getByText('3 new transactions, 1 row without a holding')).toBeVisible()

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

    // Without the first purchase the rest cannot lead to ten units, and the page says so.
    await page.getByRole('checkbox', { name: 'Import row 1, Fond' }).uncheck()
    await page.getByRole('button', { name: 'Check again' }).click()
    await expect(outlook).toContainText('do not lead to the 10 you hold')
    await page.getByRole('checkbox', { name: 'Import row 1, Fond' }).check()

    // Another reading of the list is shown before it is saved.
    await page.getByLabel('Altceva').selectOption({ label: 'Fond' })
    await page.getByRole('button', { name: /^Save/u }).click()
    await expect(page.getByText('Nothing was saved yet')).toBeVisible()
    await page.getByRole('button', { name: 'Save 4 transactions' }).click()
    await expect(page.getByText('Imported 4 transactions.')).toBeVisible()

    await page.goto(`/holdings/${fund}/transactions`)
    const result = page.getByRole('region', { name: 'Return' })
    await expect(result).toContainText('+')
    const saved = await tenant.api.get(`/api/holdings/${fund}?depth=0`)
    expect(await saved.json()).toMatchObject({ quantity: 10 })

    await page.goto('/transactions')
    await page.getByRole('link', { name: 'Import', exact: true }).click()
    await page.getByLabel('Or paste the list').fill(`${LIST}\n25/09/2025;Dobândă;Fond;;;2,00;EUR`)
    await page.getByRole('button', { name: 'Check the list' }).click()
    await page.getByLabel('Dates look like').selectOption('day-first')
    await page.getByRole('button', { name: 'Check again' }).click()
    await expect(page.getByText('1 new transaction, 3 already recorded')).toBeVisible()

    // A long history goes to the ledger in several parts.
    const years = Array.from(
      { length: 120 },
      (_, at) => `2025-08-08,Dividend,Fond,${(at + 1) / 100}`,
    )
    await page.goto('/transactions/import')
    await page.getByLabel('Or paste the list').fill(['Date,Type,Name,Amount', ...years].join('\n'))
    await page.getByRole('button', { name: 'Check the list' }).click()
    await page.getByRole('button', { name: 'Save 120 transactions' }).click()
    await expect(page.getByText('Imported 120 transactions.')).toBeVisible()
    await page.context().close()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})

test('a list of trades fills an empty ledger with what it names', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'newholdings', String(Date.now()))
    await createDoc(tenant.api, 'accounts', { name: 'Broker', kind: 'brokerage', currency: 'EUR' })
    const page = await tenantPage(browser, tenant)
    await page.goto('/transactions/import')
    await page
      .getByLabel('Or paste the list')
      .fill(
        [
          'Date,Type,Product,ISIN,Symbol,Quantity,Amount,Currency',
          '2025-02-14,Buy,Apple,US0378331005,,3,600,USD',
          '2025-03-14,Sell,Apple,US0378331005,,1,250,USD',
          '2025-02-14,Buy,Old fund,,,2,100,EUR',
          '2025-04-14,Sell,Old fund,,,2,130,EUR',
          '2025-02-14,Sell,Never bought,,,1,50,EUR',
        ].join('\n'),
      )
    await page.getByRole('button', { name: 'Check the list' }).click()

    const adding = page.getByRole('region', { name: 'Holdings to add' })
    await expect(adding.getByText('Would hold 2')).toBeVisible()
    await expect(adding.getByText('Sold completely on')).toBeVisible()
    await expect(adding.getByText('Never bought')).toHaveCount(0)
    await expect(adding.getByText('Type its symbol')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save 2 transactions' })).toBeVisible()

    await adding.getByLabel('Symbol of Apple').fill('aapl')
    await page.getByRole('button', { name: 'Check again' }).click()
    await expect(adding.getByText('Type its symbol')).toHaveCount(0)
    await page.setViewportSize({ width: 360, height: 800 })
    await expect
      .poll(() =>
        page
          .getByRole('table', { name: 'Holdings to add' })
          .evaluate((table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0)),
      )
      .toBeLessThanOrEqual(1)
    await page.getByRole('button', { name: 'Save 4 transactions' }).click()
    await expect(page.getByText('Imported 4 transactions.')).toBeVisible()

    const { docs } = await (await tenant.api.get('/api/holdings?depth=1&sort=name')).json()
    expect(docs).toMatchObject([
      {
        name: 'Apple',
        kind: 'stock',
        symbol: 'AAPL',
        quantity: 2,
        costBasis: { amount: 400, currency: 'USD' },
      },
      { name: 'Old fund', quantity: 0, closedAt: '2025-04-14T00:00:00.000Z' },
    ])
    expect(docs[0].account.name).toBe('Broker')

    // The next list knows the ISIN, and adds nothing twice.
    await page.goto('/holdings/import')
    await page
      .getByLabel('Or paste the list')
      .fill('Product,ISIN,Quantity\nAPPLE INC,US0378331005,2')
    await page.getByRole('button', { name: 'Check the list' }).click()
    await expect(page.getByLabel('Symbol of APPLE INC')).toHaveValue('AAPL')
    await expect(page.getByText('1 already up to date')).toBeVisible()
    await page.context().close()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})

test('the cash operations of XTB become holdings with their units, in the currency of the account', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'xtb', String(Date.now()))
    await createDoc(tenant.api, 'accounts', { name: 'XTB', kind: 'brokerage', currency: 'TRY' })
    const page = await tenantPage(browser, tenant)
    await page.goto('/transactions/import')
    await page
      .getByLabel('Or paste the list')
      .fill(
        [
          'ID;Type;Time;Comment;Symbol;Amount',
          '901;Deposit;02.01.2026 09:00:00;Deposit;;1000,00',
          '902;Stock purchase;05.01.2026 10:10:00;OPEN BUY 4/4.0442 @ 74.190;XTBQA.US;-296,76',
          '903;Stock sale;20.02.2026 15:30:00;CLOSE BUY 1.125/4 @ 80.00;XTBQA.US;90,00',
        ].join('\n'),
      )
    await page.getByRole('button', { name: 'Check the list' }).click()
    await page.getByLabel('Currency if not written').selectOption('TRY')
    await page.getByRole('button', { name: 'Check again' }).click()
    const adding = page.getByRole('region', { name: 'Holdings to add' })
    await expect(adding.getByText('Would hold 2.875')).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('xtb.png'), fullPage: true })
    await page.getByRole('button', { name: 'Save 2 transactions' }).click()
    await expect(page.getByText('Imported 2 transactions')).toBeVisible()
    const { docs } = (await (await tenant.api.get('/api/transactions?depth=0')).json()) as {
      docs: readonly { quantity: number; total: { amount: number; currency: string } }[]
    }
    expect(docs.map(({ quantity }) => quantity).sort()).toEqual([1.125, 4])
    expect(JSON.stringify(docs)).toContain('"TRY"')
    await page.context().close()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})
