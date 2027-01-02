import { expect, sessionToken, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

test.describe('the site in Romanian', () => {
  test.use({ locale: 'ro-RO' })

  test('a number is read back as Romanian writes it', async ({ page }) => {
    await page.goto('/targets')
    const share = page.getByLabel('Aur (%)')
    await share.fill('1.234')
    await expect(page.getByText('Citit ca 1,234: un singur punct separă zecimalele.')).toBeVisible()
    await share.fill('abc')
    await expect(page.getByText('Scrie un număr, de exemplu')).toBeVisible()
  })

  test('every page of a member builds the same in the browser as on the server', async ({
    page,
  }) => {
    const faults: string[] = []
    page.on('pageerror', (error) => faults.push(`${page.url()} ${error.message}`))
    page.on('console', (message) => {
      if (message.type() === 'error') {
        faults.push(`${page.url()} ${message.text()}`)
      }
    })
    for (const path of [
      '/',
      '/holdings',
      '/holdings/new',
      '/holdings/import',
      '/accounts',
      '/transactions',
      '/transactions/new',
      '/transactions/import',
      '/return',
      '/exposure',
      '/targets',
      '/research',
      '/research/new',
      '/templates',
      '/policy',
      '/calendar',
      '/calendar/new',
      '/assistant',
      '/settings',
      '/settings/two-step',
    ]) {
      await page.goto(path)
      await expect(page.locator('html'), path).toHaveAttribute('lang', 'ro')
      await expect(page.locator('main h1'), path).toBeVisible()
    }
    expect(faults).toEqual([])
  })

  test('a form answers in Romanian, and the words of the member stay as they are', async ({
    page,
  }) => {
    await page.goto('/accounts/new')
    // "Cash" is also a label of ours, so a page that translated names would give it away.
    await page.getByLabel('Nume').fill('Cash')
    await page.getByRole('button', { name: 'Creează contul' }).click()
    await expect(page.locator('main')).toContainText('Cash: adăugat.')
    // The last run may have stopped before it deleted its own.
    await page
      .getByRole('row', { name: /Cash/ })
      .last()
      .getByRole('link', { name: 'Modifică' })
      .click()
    await page.getByText('Șterge acest cont').click()
    await page.getByRole('button', { name: 'Da, șterge' }).click()
    await expect(page.locator('main')).toContainText('Contul a fost șters.')
  })
})

test.describe('the choice of a language', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test.describe('in a Romanian browser', () => {
    test.use({ locale: 'ro-RO' })

    test('starts in Romanian, and English stays once chosen', async ({ page }) => {
      await page.goto('/welcome')
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Un registru doar al tău.')
      await page.getByRole('link', { name: 'English' }).click()
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('A ledger of one’s own.')
      await page.goto('/login')
      await expect(page.locator('html')).toHaveAttribute('lang', 'en')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    })

    test('the legal pages say that they are in English', async ({ page }) => {
      await page.goto('/privacy')
      await expect(page.getByText('Această pagină există doar în engleză.')).toBeVisible()
    })
  })

  test('an English browser can choose Romanian, and moves on in it', async ({ page }) => {
    await page.goto('/welcome')
    await page.getByRole('link', { name: 'Română' }).click()
    await expect(page).toHaveURL('/welcome?lang=ro')
    await page
      .getByRole('link', { name: 'Uită-te întâi la un portofoliu de exemplu' })
      .first()
      .click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'ro')
    await page.getByRole('link', { name: 'Dețineri', exact: true }).first().click()
    await expect(page.locator('main')).toContainText('Fond pe indicele mondial')
    await page.getByRole('link', { name: 'Calendar' }).first().click()
    await expect(page.locator('main')).toContainText('De actualizat valoarea apartamentului')
  })
})

test('the phone gets its words in Romanian without being sent to another address', async ({
  request,
}) => {
  // iOS drops the sign-in header on a redirect, which then reads as a session that has ended.
  const answer = await request.get('/api/mobile/exposure?lang=ro', {
    headers: { Authorization: `Bearer ${sessionToken()}` },
    maxRedirects: 0,
  })
  expect(answer.status()).toBe(200)
})

test('the first alert decides the language of its emails, and the settings change it', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  let tenant: Tenant | undefined
  try {
    tenant = await createTenant(playwright, owner, 'mail-language', String(Date.now()))
    const id = await createDoc(tenant.api, 'holdings', {
      name: 'ASML',
      kind: 'stock',
      valuation: 'price-feed',
      symbol: 'ASML.AS',
      quantity: 1,
    })
    const { api } = tenant
    const kept = async () =>
      ((await (await api.get('/api/user-settings/mine')).json()) as { emailLanguage?: unknown })
        .emailLanguage
    expect(await kept()).toBeNull()

    const page = await tenantPage(browser, tenant)
    await page.goto(`/holdings/${id}/edit?lang=ro`, { waitUntil: 'networkidle' })
    await page.getByText('Adaugă o alertă').first().click()
    await page.getByLabel('Regulă').selectOption('crosses-below')
    await page.getByLabel('Prag').fill('10')
    await page.getByRole('button', { name: 'Adaugă regula' }).click()
    await expect.poll(kept).toBe('ro')

    // A later alert on a page in English leaves the stored language alone.
    await page.goto(`/holdings/${id}/edit?lang=en`, { waitUntil: 'networkidle' })
    await page.getByText('Add an alert rule').first().click()
    await page.getByLabel('Rule').selectOption('crosses-above')
    await page.getByLabel('Threshold').fill('9000')
    await page.getByRole('button', { name: 'Add rule' }).click()
    await expect
      .poll(async () => {
        const found = await api.get('/api/alerts?limit=0')
        return ((await found.json()) as { totalDocs: number }).totalDocs
      })
      .toBe(2)
    expect(await kept()).toBe('ro')

    await page.goto('/settings?lang=en', { waitUntil: 'networkidle' })
    const language = page.getByLabel('Language of the alert emails')
    await expect(language).toHaveValue('ro')
    await language.selectOption('English')
    await page.getByRole('button', { name: 'Save valuation settings' }).click()
    await expect.poll(kept).toBe('en')
    await page.context().close()
  } finally {
    if (tenant !== undefined) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})
