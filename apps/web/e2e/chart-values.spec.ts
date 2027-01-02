import { expect, test } from './support/fixtures'

test.describe('exact values on a chart', () => {
  test.use({ storageState: { cookies: [], origins: [] }, hasTouch: true })

  test.beforeEach(async ({ page }) => {
    await page.goto('/sample')
    await expect(page.getByRole('button', { name: 'Leave the sample' })).toBeVisible()
  })

  test('the net worth of a day, by touch and by keyboard', async ({ page }) => {
    await page.goto('/?range=1y', { waitUntil: 'networkidle' })
    const figure = page.locator('figure').filter({ has: page.getByRole('slider') })
    const caption = figure.locator('figcaption')
    const last = (await caption.textContent()) ?? ''
    expect(last).toMatch(/20\d\d.*EUR/u)

    await figure.scrollIntoViewIfNeeded()
    const box = await figure.getByRole('img').boundingBox()
    await page.touchscreen.tap((box?.x ?? 0) + 30, (box?.y ?? 0) + 20)
    await expect(caption).not.toHaveText(last)
    await page.screenshot({ path: test.info().outputPath('touch.png') })

    // Another range starts at its latest day again.
    await page.getByRole('link', { name: '30 days' }).click()
    await expect(caption).toHaveText(last)

    const days = figure.getByRole('slider', { name: 'Day on the chart' })
    await days.focus()
    await days.press('End')
    await days.press('ArrowLeft')
    await expect(caption).not.toHaveText(last)
    await expect(days).toHaveAttribute('aria-valuetext', /20\d\d, [\d,]+ EUR/u)

    await page.getByRole('button', { name: 'Hide amounts' }).first().click()
    await expect(caption).toContainText('amount hidden')
    await expect(days).toHaveAttribute('aria-valuetext', /amount hidden/u)
  })

  test('the price and the valuation of a day in a note', async ({ page }) => {
    await page.goto('/research/1', { waitUntil: 'networkidle' })
    const figure = page.locator('figure').filter({ has: page.getByRole('slider') })
    const days = figure.getByRole('slider', { name: 'Day on the chart' })
    await expect(days).toHaveAttribute('aria-valuetext', /20\d\d, Valuation [\d.,]+ \w+, Price /u)
    const last = (await figure.locator('figcaption').textContent()) ?? ''
    await days.focus()
    await days.press('Home')
    await expect(figure.locator('figcaption')).not.toHaveText(last)
    await page.screenshot({ path: test.info().outputPath('note.png') })
  })
})
