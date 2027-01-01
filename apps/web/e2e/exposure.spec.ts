import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

test('a member describes a fund and a stock, and sees what the money is in', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'exposure', String(Date.now()))
    const ids: Record<string, number> = {}
    for (const [name, kind, amount] of [
      ['World fund', 'fund', 900],
      ['Oil company', 'stock', 100],
      ['Savings', 'cash', 500],
    ] as const) {
      ids[name] = await createDoc(tenant.api, 'holdings', {
        name,
        kind,
        valuation: 'manual',
        quantity: 1,
        manualValue: { amount, currency: 'EUR' },
      })
    }
    const refused = await tenant.api.patch(`/api/holdings/${ids['World fund']}`, {
      data: { sectors: { widgets: 5 } },
    })
    expect(refused.status()).toBe(400)

    const page = await tenantPage(browser, tenant)
    await page.goto('/')
    await page.getByRole('link', { name: 'See its sectors and countries' }).click()
    const toDescribe = page.getByRole('region', { name: 'To describe' })
    await expect(toDescribe.getByRole('link')).toHaveText(['World fund', 'Oil company'])

    await toDescribe.getByRole('link', { name: 'World fund' }).click()
    const holdingsFile = (weight: number) => ({
      name: 'fund.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        [
          'Fund Holdings as of,"24/Dec/2026"',
          'Ticker,Name,Sector,Asset Class,Weight (%),Location',
          `"A","CHIPS","Information Technology","Equity","${weight}","United States"`,
          '"B","OIL","Energy","Equity","25.50","Atlantis"',
          '"USD","USD CASH","Cash and/or Derivatives","Cash","0.40","United States"',
        ].join('\n'),
      ),
    })
    const file = page.getByLabel('File with what the fund holds')
    await page.getByLabel('Countries (%)').fill('Japan 7')
    await file.setInputFiles(holdingsFile(174.1))
    await page.getByRole('button', { name: 'Read the file' }).click()
    await expect(page.getByRole('alert')).toContainText('do not add up to a whole fund')
    await expect(page.getByLabel('Countries (%)')).toHaveValue('Japan 7')
    await file.setInputFiles(holdingsFile(74.1))
    await page.getByRole('button', { name: 'Read the file' }).click()
    await expect(
      page.getByText('Added up from 2 holdings of the fund, together 99.6% of it.'),
    ).toContainText('Atlantis')
    await expect(page.getByLabel('Sectors (%)')).toHaveValue('Technology 74.1\nEnergy 25.5')
    await expect(page.getByLabel('Countries (%)')).toHaveValue('United States 74.1')
    await page.screenshot({ path: test.info().outputPath('fund-file.png'), fullPage: true })
    // Nothing is saved until the member says so.
    await page.goto('/exposure')
    await toDescribe.getByRole('link', { name: 'World fund' }).click()
    await expect(page.getByLabel('Sectors (%)')).toHaveValue('')
    await page.getByLabel('Sectors (%)').fill('Information Technology 30%\nEnergy 10%')
    await page.getByLabel('Countries (%)').fill('United States 60\nWakanda 5')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('alert')).toContainText(
      'No country is known by the name in “Wakanda 5”.',
    )
    await expect(page.getByLabel('Sectors (%)')).toHaveValue(/Information Technology 30%/u)
    await page.getByLabel('Countries (%)').fill('United States 60\nJapan 5')
    await page.getByRole('button', { name: 'Save' }).click()

    await toDescribe.getByRole('link', { name: 'Oil company' }).click()
    await page.getByLabel('Sector', { exact: true }).selectOption('Energy')
    await page.getByLabel('Country', { exact: true }).selectOption('Romania')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Updated Oil company.')).toBeVisible()
    await expect(toDescribe).toHaveCount(0)

    const sectors = page.getByRole('table', { name: 'Your stocks and funds, by sector' })
    await expect(sectors.getByRole('row', { name: /Technology/u })).toContainText('27.0%')
    await expect(sectors.getByRole('row', { name: /Energy/u })).toContainText('19.0%')
    await expect(sectors.getByRole('row', { name: /Not known/u })).toContainText('54.0%')
    const countries = page.getByRole('table', { name: 'Your stocks and funds, by country' })
    await expect(countries.getByRole('row', { name: /Romania/u })).toContainText('10.0%')
    const currencies = page.getByRole('table', { name: 'Your stocks and funds, by currency' })
    await expect(currencies.getByRole('row', { name: /EUR/u })).toContainText('100.0%')

    // A second holding of one symbol keeps what the first one lends, until its own list differs.
    const twins: number[] = []
    for (const name of ['First', 'Second']) {
      twins.push(
        await createDoc(tenant.api, 'holdings', {
          name,
          kind: 'fund',
          valuation: 'price-feed',
          symbol: 'ASML.AS',
          quantity: 1,
          ...(name === 'First' ? { sectors: { energy: 40 }, countries: { JP: 90 } } : {}),
        }),
      )
    }
    // Typing over a filled box while the page starts up can leave the old text behind the new.
    await page.goto(`/holdings/${twins[1]}/exposure`, { waitUntil: 'networkidle' })
    await expect(page.getByText(/for the same symbol in another holding/u)).toBeVisible()
    await page.getByLabel('Countries (%)').fill('France 80')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Updated Second.')).toBeVisible()
    const second = await (await tenant.api.get(`/api/holdings/${twins[1]}`)).json()
    expect(second).toMatchObject({ sectors: null, countries: { FR: 80 } })

    // The companies of the two funds are kept once the member saves, and shown beside the shares.
    await createDoc(tenant.api, 'holdings', {
      name: 'Chips',
      kind: 'stock',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 50, currency: 'EUR' },
    })
    const tech = await createDoc(tenant.api, 'holdings', {
      name: 'Tech fund',
      kind: 'fund',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 100, currency: 'EUR' },
    })
    for (const [id, weight] of [
      [ids['World fund'], 74.1],
      [tech, 20],
    ] as const) {
      await page.goto(`/holdings/${id}/exposure`, { waitUntil: 'networkidle' })
      await file.setInputFiles(holdingsFile(weight))
      await page.getByRole('button', { name: 'Read the file' }).click()
      await expect(page.getByText('Saving also keeps 2 companies from it.')).toBeVisible()
      await page.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByText(/^Updated /u)).toBeVisible()
    }
    const companies = page.getByRole('region', { name: 'Companies you own the most of' })
    await expect(companies.getByRole('row', { name: /Chips/u })).toContainText('737')
    await expect(companies.getByRole('row', { name: /Chips/u })).toContainText(
      'directly, the rest through funds',
    )
    await expect(companies.getByRole('listitem').first()).toHaveText(
      /Tech fund and World fund|World fund and Tech fund/u,
    )
    await expect(companies.getByRole('listitem').first()).toContainText('45.5%')
    await page.screenshot({ path: test.info().outputPath('companies.png'), fullPage: true })
    const listed = await (
      await tenant.api.get(`/api/holdings/${tech}?select[contents]=false`)
    ).json()
    expect(listed).not.toHaveProperty('contents')
    const versions = await (
      await tenant.api.get(
        `/api/holdings/versions?where[parent][equals]=${tech}&select[version][quantity]=true&select[version][splitDecisions]=true`,
      )
    ).json()
    expect(versions.docs[0].version).toMatchObject({ quantity: 1 })
    expect(versions.docs[0].version).not.toHaveProperty('contents')

    // Saving without a file keeps them, and the member can have them forgotten.
    await page.goto(`/holdings/${tech}/exposure`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(companies.getByText('45.5%')).toBeVisible()
    await page.goto(`/holdings/${tech}/exposure`, { waitUntil: 'networkidle' })
    await page.getByLabel('Forget the companies of this fund').check()
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(companies.getByRole('link', { name: 'Tech fund' })).toBeVisible()

    await page.goto(`/holdings/${ids['Savings']}/exposure`)
    await expect(page.getByRole('heading', { name: /not found/iu })).toBeVisible()
    await page.context().close()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})
