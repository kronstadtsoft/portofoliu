import { expect, test } from './support/fixtures'
import { landingHeadline, studioCredit, untilLive } from './support/views'

const NO_SESSION = { cookies: [], origins: [] }

test.describe('the front door, cookieless', () => {
  test.use({ storageState: NO_SESSION })

  test('the bare address opens the landing page, deep links still open the form', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(page).toHaveURL('/welcome')
    await expect(landingHeadline(page)).toBeVisible()

    await page.goto('/holdings')
    await expect(page).toHaveURL('/login?next=%2Fholdings')
  })

  test('the landing page may be indexed and offers both doors', async ({ page }) => {
    const response = await page.goto('/welcome')
    expect(response?.headers()['x-robots-tag']).toBeUndefined()
    await expect(page).toHaveTitle('Portofoliu — a free, private ledger of what you own and owe')
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://portofoliu.app/welcome',
    )
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      'https://portofoliu.app/og-image.png',
    )
    await expect(page.getByRole('link', { name: 'Sign in' })).toHaveCount(3)
    await expect(page.getByRole('link', { name: 'Sign up free' })).toHaveCount(2)
    await expect(page.getByRole('link', { name: 'Sign up free' }).first()).toHaveAttribute(
      'href',
      '/signup',
    )
    await expect(page.getByRole('link', { name: /View the source on GitHub/ })).toHaveAttribute(
      'href',
      'https://github.com/kronstadtsoft/portofoliu',
    )
    await expect(page.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms')
  })

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 850 },
  ]) {
    test(`both doors open above the fold at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await page.goto('/welcome')
      await expect(page.getByRole('link', { name: 'Sign up free' }).first()).toBeInViewport()
      await expect(page.getByRole('link', { name: 'Sign in' }).nth(1)).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width)
    })
  }

  test('the product showcase is labelled as invented and switches between all four views', async ({
    page,
  }) => {
    await page.goto('/welcome')
    const showcase = page.getByRole('figure', { name: /Demo figures are invented/ })
    await expect(showcase.getByText('Inside the ledger · invented demo figures')).toBeVisible()

    const netWorthTab = showcase.getByRole('tab', { name: 'Net worth' })
    const holdingsTab = showcase.getByRole('tab', { name: 'Holdings' })
    const researchTab = showcase.getByRole('tab', { name: 'Research' })
    const claudeTab = showcase.getByRole('tab', { name: 'With Claude' })

    await expect(netWorthTab).toHaveAttribute('aria-selected', 'true')
    await expect(showcase.getByRole('tabpanel')).toHaveAttribute('tabindex', '0')
    await expect(showcase.locator('img')).toBeVisible()

    await untilLive(holdingsTab)
    await holdingsTab.click()
    await expect(holdingsTab).toHaveAttribute('aria-selected', 'true')
    await expect(showcase.getByRole('img', { name: /Holdings screen/ })).toBeVisible()

    await holdingsTab.press('ArrowRight')
    await expect(researchTab).toBeFocused()
    await expect(researchTab).toHaveAttribute('aria-selected', 'true')
    await expect(showcase.getByRole('img', { name: /Northwind Rail/ })).toBeVisible()

    await researchTab.press('End')
    await expect(claudeTab).toBeFocused()
    await expect(claudeTab).toHaveAttribute('aria-selected', 'true')
    await expect(showcase.getByText('Called portfolio_summary · list_research')).toBeVisible()
    await expect(
      showcase.getByRole('link', { name: /Claude Connectors directory/ }),
    ).toHaveAttribute('href', 'https://claude.ai/directory/connectors/portofoliu')

    await claudeTab.press('Home')
    await expect(netWorthTab).toBeFocused()
    await expect(netWorthTab).toHaveAttribute('aria-selected', 'true')

    await netWorthTab.press('ArrowLeft')
    await expect(claudeTab).toBeFocused()
    await expect(claudeTab).toHaveAttribute('aria-selected', 'true')
  })

  test('credits the studio in the page flow', async ({ page }) => {
    await page.goto('/welcome')

    const credit = studioCredit(page)

    await expect(credit).toBeVisible()
    await expect(credit).toHaveAttribute('href', 'https://kronstadtsoft.ro')
    await expect(credit).toHaveAttribute('target', '_blank')
    await expect(credit).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(credit).toContainText('↗')
  })

  test('a short page shows the credit without a scroll', async ({ page }) => {
    await page.goto('/login')

    await expect(studioCredit(page)).toBeInViewport()
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
    ).toBe(0)
  })

  test('a stale session cookie still ends at the expired notice', async ({ page }) => {
    await page.goto('/welcome')
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noDocumentCookie: a `__Host-` cookie cannot be
      document.cookie = '__Host-payload-token=stale-and-invalid; Path=/; Secure; SameSite=Lax'
    })
    expect(await page.evaluate(() => document.cookie)).toContain('__Host-payload-token')

    await page.goto('/')
    await expect(page).toHaveURL('/login?ended=expired')
    expect(await page.evaluate(() => document.cookie)).toBe('')
  })

  test('no page here may be framed by another site', async ({ request }) => {
    for (const path of ['/welcome', '/login', '/connect']) {
      const response = await request.get(path, { maxRedirects: 0 })
      const headers = response.headers()
      expect(headers['content-security-policy'], `${path} named no frame-ancestors`).toContain(
        "frame-ancestors 'none'",
      )
      expect(headers['x-frame-options'], `${path} did not deny framing outright`).toBe('DENY')
    }
  })

  test('robots.txt opens the public pages and closes the app', async ({ request }) => {
    const response = await request.get('/robots.txt')
    expect(response.status()).toBe(200)
    const body = await response.text()
    expect(body).toContain('Allow: /welcome\n')
    expect(body).toContain('Allow: /assistants\n')
    expect(body).toContain('Disallow: /settings\n')
    expect(body).toContain('Sitemap: https://portofoliu.app/sitemap.xml\n')
  })

  test('the crawler files answer, and the app stays out of the index', async ({ request }) => {
    const sitemap = await request.get('/sitemap.xml')
    expect(sitemap.status()).toBe(200)
    expect(await sitemap.text()).toContain('<loc>https://portofoliu.app/assistants</loc>')

    const llms = await request.get('/llms.txt')
    expect(llms.status()).toBe(200)
    expect(await llms.text()).toContain('https://mcp.portofoliu.app/mcp')

    const og = await request.get('/og-image.png')
    expect(og.status()).toBe(200)
    expect(og.headers()['content-type']).toBe('image/png')

    for (const path of ['/login', '/signup', '/holdings']) {
      const response = await request.get(path, { maxRedirects: 0 })
      expect(response.headers()['x-robots-tag'], path).toBe('noindex, nofollow')
    }
  })

  test('the assistants page opens without a session', async ({ page }) => {
    await page.goto('/assistants')
    await expect(page).toHaveURL('/assistants')
    await expect(
      page.getByRole('heading', { level: 1, name: 'Your ledger, in your assistant.' }),
    ).toBeVisible()
    await expect(page.getByText('https://mcp.portofoliu.app/mcp').first()).toBeVisible()
    await expect(page.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms')
  })

  test('an unknown address renders the styled 404, not the scaffold', async ({ page }) => {
    const response = await page.goto('/no-such-page')
    expect(response?.status()).toBe(404)
    await expect(
      page.getByRole('heading', { level: 1, name: 'There is no page here' }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: 'To the front page' })).toBeVisible()
    await expect(studioCredit(page)).toBeInViewport()
    await expect(page.getByText('Oops!')).toHaveCount(0)
  })
})

test.describe('the front door, signed in', () => {
  test('an active account never sees the landing page', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Net worth' })).toBeVisible()
    await expect(studioCredit(page)).toBeVisible()

    await page.goto('/welcome')
    await expect(page).toHaveURL('/')
  })
})
