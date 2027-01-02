import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures'

const DARK_PAPER_BELOW = 0.5

/** How light the page is drawn, from 0 to 1, whatever the colour is written as. */
const lightness = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement('canvas').getContext('2d')
    if (canvas === null) {
      throw new Error('no canvas')
    }
    canvas.fillStyle = getComputedStyle(document.body).backgroundColor
    canvas.fillRect(0, 0, 1, 1)
    return (canvas.getImageData(0, 0, 1, 1).data[0] ?? 0) / 255
  })

test.describe('light or dark', () => {
  test.use({ colorScheme: 'light' })

  test('the choice holds on every page until the device decides again', async ({ page }) => {
    const faults: string[] = []
    page.on('pageerror', (error) => faults.push(error.message))
    await page.goto('/settings', { waitUntil: 'networkidle' })
    const choice = page.getByRole('navigation', { name: 'Appearance' })
    await expect(choice.getByText('Same as the device')).toHaveAttribute('aria-current', 'true')

    await choice.getByText('Dark').click()
    await expect(choice.getByText('Dark')).toHaveAttribute('aria-current', 'true')
    await expect(page).toHaveURL('/settings#appearance')
    await expect(choice).toBeInViewport()
    expect(await lightness(page)).toBeLessThan(DARK_PAPER_BELOW)

    await page.goto('/', { waitUntil: 'networkidle' })
    expect(await lightness(page)).toBeLessThan(DARK_PAPER_BELOW)
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#15120e')
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
    await page.emulateMedia({ media: 'screen' })

    await page.goto('/settings', { waitUntil: 'networkidle' })
    await choice.getByText('Same as the device').click()
    await expect(choice.getByText('Same as the device')).toHaveAttribute('aria-current', 'true')
    expect(await lightness(page)).toBeGreaterThan(DARK_PAPER_BELOW)
    await page.emulateMedia({ colorScheme: 'dark' })
    expect(await lightness(page)).toBeLessThan(DARK_PAPER_BELOW)
    await page.goto('/settings?appearance=light', { waitUntil: 'networkidle' })
    expect(await lightness(page)).toBeGreaterThan(DARK_PAPER_BELOW)
    await page.goto('/there-is-no-such-page')
    expect(await lightness(page)).toBeGreaterThan(DARK_PAPER_BELOW)
    expect(faults).toEqual([])
  })
})
