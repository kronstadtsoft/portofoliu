import { expect, test } from './support/fixtures'
import { landingHeadline } from './support/views'

const NO_SESSION = { cookies: [], origins: [] }

test.describe('without a session', () => {
  test.use({ storageState: NO_SESSION })

  test('the dashboard redirects to the landing page', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL('/welcome')
    await expect(landingHeadline(page)).toBeVisible()
  })

  test('a deep link redirects and remembers where it was going', async ({ page }) => {
    await page.goto('/research')
    await expect(page).toHaveURL('/login?next=%2Fresearch')
  })

  test('the login page renders its form', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page.getByLabel('Password')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  test('the _routes data-loader bypass is closed', async ({ request }) => {
    const response = await request.get('/holdings.data?_routes=routes%2Fholdings')
    const body = await response.text()

    expect(body).toContain('SingleFetchRedirect')
    expect(body).toContain('/login')
    for (const leak of ['baseCurrency', 'subtotal', 'holdingCount', 'archivedGroups']) {
      expect(body, `holdings data leaked "${leak}" to an anonymous caller`).not.toContain(leak)
    }
  })
})

test.describe('the dev session', () => {
  test.use({ storageState: NO_SESSION })

  test('signs in through /dev-login and back out through the shell', async ({ page }) => {
    await page.goto('/dev-login')
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Net worth' })).toBeVisible()

    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page).toHaveURL('/login')

    await page.goto('/holdings')
    await expect(page).toHaveURL('/login?next=%2Fholdings')
  })
})
