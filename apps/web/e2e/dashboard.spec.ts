import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { readInteger, readMoney, readPercent, sum } from './support/parse'
import { netWorthStat, stat } from './support/views'

const LEGEND_TOLERANCE = 0.3

const MANUAL_TITLE = 'Valued by hand, not per unit'

const STALE_TITLE = 'Stale. No refresh has succeeded since'

function ledgerRows(page: Page): Locator {
  return page.getByRole('region', { name: 'Holdings' }).locator('tbody tr')
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Net worth' })).toBeVisible()
})

test('the net worth figure is a positive amount in the base currency', async ({ page }) => {
  const { amount, currency } = await readMoney(netWorthStat(page).value)
  expect(amount).toBeGreaterThan(0)
  expect(currency).toBe('EUR')
})

test('the positions count is the sum of the valued and unvalued in its footnote', async ({
  page,
}) => {
  const positions = stat(page, 'Holdings')
  const total = await readInteger(positions.value)
  const footnote = await positions.footnote.innerText()

  const match = /(\d+) valued · (\d+) unvalued · (\d+) stale/.exec(footnote)
  expect(match, `unexpected positions footnote: ${footnote}`).not.toBeNull()
  const valued = Number(match?.[1] ?? -1)
  const unvalued = Number(match?.[2] ?? -1)

  expect(total).toBe(valued + unvalued)
  await expect(ledgerRows(page)).toHaveCount(total)
})

test('the donut legend percentages add up to a whole', async ({ page }) => {
  const legend = page.locator('svg + div ul li')
  const count = await legend.count()
  expect(count).toBeGreaterThan(0)

  const shares = await Promise.all(
    Array.from({ length: count }, async (_unused, index) => await readPercent(legend.nth(index))),
  )
  for (const share of shares) {
    expect(share).toBeGreaterThan(0)
  }
  expect(sum(shares)).toBeGreaterThan(100 - LEGEND_TOLERANCE)
  expect(sum(shares)).toBeLessThan(100 + LEGEND_TOLERANCE)
})

test('a hand-valued holding shows a dash for quantity and price but still carries a value', async ({
  page,
}) => {
  const manual = ledgerRows(page).filter({ has: page.locator(`[title="${MANUAL_TITLE}"]`) })
  const count = await manual.count()
  expect(count, 'no hand-valued holding on the dashboard to guard').toBeGreaterThan(0)

  for (let index = 0; index < count; index += 1) {
    const cells = manual.nth(index).locator('td')
    await expect(cells.nth(2)).toHaveText('—')
    await expect(cells.nth(3)).toHaveText('—')
    const value = await readMoney(cells.nth(4))
    expect(value.amount).toBeGreaterThan(0)
  }
})

test('the stale badges match the stale count in the footnote', async ({ page }) => {
  const footnote = await stat(page, 'Holdings').footnote.innerText()
  const staleCount = Number(/(\d+) stale/.exec(footnote)?.[1] ?? -1)
  expect(staleCount).toBeGreaterThanOrEqual(0)

  const badges = ledgerRows(page).locator(`[title^="${STALE_TITLE}"]`)
  await expect(badges).toHaveCount(staleCount)

  if (staleCount > 0) {
    await expect(netWorthStat(page).footnote).toContainText('not refreshed since')
    await expect(netWorthStat(page).footnote.locator(`[title^="${STALE_TITLE}"]`)).toHaveCount(1)
  }
})
