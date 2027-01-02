import { expect, test } from './support/fixtures'

test.describe('the sample portfolio, before signing up', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test.beforeEach(async ({ page }) => {
    await page.goto('/welcome')
    await page.getByRole('link', { name: 'Look around a sample portfolio first' }).first().click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('region', { name: 'Sample portfolio' })).toBeVisible()
  })

  const PAGES = [
    ['/', /World Index Fund/],
    ['/?range=1y', /World Index Fund/],
    ['/holdings', /Gold coins/],
    ['/holdings/1/edit', /World Index Fund/],
    ['/holdings/2/transactions', /Dividend/],
    ['/holdings/2/exposure', /Northwind Rail/],
    ['/accounts', /Everyday bank/],
    ['/accounts/1', /Long-term portfolio/],
    ['/accounts/1/edit', /Long-term portfolio/],
    ['/transactions', /Northwind Rail/],
    ['/transactions/new', /Northwind Rail/],
    ['/transactions/1/edit', /World Index Fund/],
    ['/transactions/import', /Import/],
    ['/holdings/import', /Import/],
    ['/holdings/new', /Kind/],
    ['/return', /Northwind Rail/],
    ['/summary', /Northwind Rail/],
    ['/alerts', /Northwind Rail/],
    ['/exposure', /Technology/],
    ['/targets', /Property/],
    ['/research', /Meadow Foods/],
    ['/research/1', /freight trains/],
    ['/research/2', /Harbor Software/],
    ['/research/1/edit', /Northwind Rail/],
    ['/policy', /leaves room for me to be wrong/],
    ['/policy/1/edit', /Investment methodology/],
    ['/policy/1/history', /Investment methodology/],
    ['/policy/1/compare', /Investment methodology/],
    ['/calendar', /Update the apartment value/],
    ['/calendar/new', /Gold coins/],
    ['/calendar/2/edit', /Northwind Rail annual results/],
    ['/templates', /Quality compounder/],
  ] as const

  test('every page works on the invented ledger', async ({ page }) => {
    for (const [path, words] of PAGES) {
      const answer = await page.goto(path)
      expect(answer?.status(), path).toBe(200)
      expect(answer?.headers()['x-robots-tag'], path).toBe('noindex, nofollow')
      await expect(page, path).toHaveURL(path)
      await expect(page.locator('main'), path).toContainText(words)
    }
  })

  test('the calendar names expected dividends, which open the form filled in', async ({ page }) => {
    await page.goto('/calendar')
    const expected = page.getByRole('region', { name: 'Expected dividends' })
    await expect(expected.getByRole('listitem').first()).toContainText('around')
    await expected.getByRole('link', { name: 'Northwind Rail' }).first().click()

    await expect(page).toHaveURL(/\/calendar\/new\?date=\d{4}-\d{2}-\d{2}&dividend=\d+$/)
    await expect(page.getByLabel('Title')).toHaveValue('Northwind Rail ex-dividend')
    await expect(page.getByLabel('Type')).toHaveValue('ex-dividend')
    await expect(page.getByText('The day below is an estimate')).toBeVisible()
    await expect(page.getByLabel('Link to')).toHaveValue(/^holding:\d+$/)
  })

  test('a form keeps what was typed and says that nothing was saved', async ({ page }) => {
    await page.goto('/accounts/new')
    const name = page.getByLabel('Name')
    await name.fill('My own account')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('status').first()).toContainText('That was not saved')
    await expect(name).toHaveValue('My own account')
    await page.goto('/accounts')
    await expect(page.locator('main')).not.toContainText('My own account')
  })

  test('the pages about a membership still ask for a sign-in', async ({ page }) => {
    await page.goto('/settings')
    await expect(page).toHaveURL('/login?next=%2Fsettings')
    await page.goto('/assistant')
    await expect(page).toHaveURL('/login?next=%2Fassistant')
  })

  test('leaving it leads back to the front door', async ({ page }) => {
    await page.getByRole('button', { name: 'Leave the sample' }).click()
    await expect(page).toHaveURL('/welcome')
    await page.goto('/')
    await expect(page).toHaveURL('/welcome')
  })

  test('it fits a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    for (const path of ['/', '/holdings', '/research/1', '/return']) {
      await page.goto(path)
      await expect(page.getByRole('button', { name: 'Leave the sample' })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(390)
    }

    // The five sections stay in one row, on a narrow phone too.
    for (const [width, language] of [
      [390, 'ro'],
      [388, 'ro'],
      [375, 'ro'],
      [360, 'ro'],
      [360, 'en'],
    ] as const) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(`/?lang=${language}`)
      const sections = page.locator('header nav > div:first-child a:visible')
      const tops = await sections.evaluateAll((links) =>
        links.map((link) => link.getBoundingClientRect().top),
      )
      expect(tops).toHaveLength(5)
      expect(new Set(tops).size, `${language} ${width}`).toBe(1)
    }
  })
})

test('a member who opens the sample link gets their own ledger', async ({ page }) => {
  await page.goto('/sample')
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('region', { name: 'Net worth' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Sample portfolio' })).toHaveCount(0)
})
