import { expect, test } from './support/fixtures'

const NO_SESSION = { cookies: [], origins: [] }

test.describe('the legal pages, cookieless', () => {
  test.use({ storageState: NO_SESSION })

  test('the privacy notice opens without a session and may be indexed', async ({ page }) => {
    await page.goto('/privacy')
    await expect(page).toHaveURL('/privacy')
    await expect(page).toHaveTitle('Privacy — Portofoliu')
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://portofoliu.app/privacy',
    )
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible()
    await expect(page.getByText('Last updated 18 December 2026')).toBeVisible()
  })

  test('the notice names the controller and a live contact address', async ({ page }) => {
    await page.goto('/privacy')
    await expect(page.getByText('KRONSTADT FAMILY INVEST SRL').first()).toBeVisible()
    await expect(page.getByText('Trade Register under no. J2020000762081')).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'privacy@portofoliu.app' }).first(),
    ).toHaveAttribute('href', 'mailto:privacy@portofoliu.app')
  })

  test('the load-bearing claims are the ones the code can stand behind', async ({ page }) => {
    await page.goto('/privacy')
    await expect(page.getByText('Your records are stored in the European Union.')).toBeVisible()
    await expect(page.getByText('The bot check on the public forms runs on')).toBeVisible()
    await expect(page.getByText('You can delete your membership yourself')).toBeVisible()
    await expect(page.getByText('can reach every record held here')).toBeVisible()
    await expect(page.getByText('it is discarded after seven days')).toBeVisible()
    await expect(page.getByText('Standard Contractual Clauses')).toBeVisible()
  })

  test('the terms open without a session and disclaim advice', async ({ page }) => {
    await page.goto('/terms')
    await expect(page.getByText('Trade Register no. J2020000762081')).toBeVisible()
    await expect(page).toHaveTitle('Terms — Portofoliu')
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1, name: 'Terms' })).toBeVisible()
    await expect(page.getByText('Nothing in Portofoliu is financial advice')).toBeVisible()
  })

  test('each page carries the other, and the way home', async ({ page }) => {
    await page.goto('/privacy')
    await page.getByRole('link', { name: 'Terms', exact: true }).click()
    await expect(page).toHaveURL('/terms')

    await page.getByRole('link', { name: 'Privacy', exact: true }).click()
    await expect(page).toHaveURL('/privacy')

    await page.getByRole('link', { name: 'To the front page' }).click()
    await expect(page).toHaveURL('/welcome')
  })

  test('the public surfaces reach the notice', async ({ page }) => {
    await page.goto('/welcome')
    await expect(page.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy')
    await expect(page.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms')

    await page.goto('/signup')
    await expect(page.getByRole('link', { name: 'the privacy notice' })).toHaveAttribute(
      'href',
      '/privacy',
    )
  })
})
