import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { readInteger, readMoney, readPercent, sum } from './support/parse'
import { netWorthStat, stat } from './support/views'

const LEGEND_TOLERANCE = 0.3

const MANUAL_TITLE = 'Valued by hand, not per unit'

const STALE_TITLE = 'Stale. No refresh has succeeded since'

/** The dashboard lists the largest holdings and sums the rest in one closing row. */
const LISTED = 10

function ledger(page: Page): Locator {
  return page.getByRole('table', { name: 'Holdings' })
}

function ledgerRows(page: Page): Locator {
  return ledger(page).locator('tbody tr:not(:has(a[href="/holdings"]))')
}

test('the figures on the dashboard agree with each other', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Net worth' })).toBeVisible()

  await test.step('the net worth figure is a positive amount in the base currency', async () => {
    const { amount, currency } = await readMoney(netWorthStat(page).value)
    expect(amount).toBeGreaterThan(0)
    expect(currency).toBe('EUR')
  })

  await test.step('the positions count is the sum of the valued and unvalued in its footnote', async () => {
    const positions = stat(page, 'Holdings')
    const total = await readInteger(positions.value)
    const footnote = await positions.footnote.innerText()

    const match = /(\d+) valued · (\d+) unvalued · (\d+) stale/.exec(footnote)
    expect(match, `unexpected positions footnote: ${footnote}`).not.toBeNull()
    const valued = Number(match?.[1] ?? -1)
    const unvalued = Number(match?.[2] ?? -1)

    expect(total).toBe(valued + unvalued)
    await expect(ledgerRows(page)).toHaveCount(Math.min(total, LISTED))
    const more = ledger(page).getByRole('link', { name: /^\d+ more holdings?$/ })
    if (total > LISTED) {
      await expect(more).toHaveText(
        `${total - LISTED} more holding${total - LISTED === 1 ? '' : 's'}`,
      )
    } else {
      await expect(more).toHaveCount(0)
    }
  })

  await test.step('the listed rows and the closing row add up to net worth', async () => {
    const values = ledger(page).locator('tbody tr td:nth-last-child(2)')
    const count = await values.count()
    const amounts = await Promise.all(
      Array.from({ length: count }, async (_unused, index) => {
        const text = await values.nth(index).innerText()
        return text.trim() === 'unvalued' ? 0 : (await readMoney(values.nth(index))).amount
      }),
    )
    const { amount } = await readMoney(netWorthStat(page).value)
    expect(Math.abs(sum(amounts) - amount)).toBeLessThan(count)
  })

  await test.step('the donut legend percentages add up to a whole', async () => {
    const legend = page
      .getByRole('table', { name: 'What you own, by category' })
      .locator('tbody tr')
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

  await test.step('a hand-valued holding shows a dash for quantity and price but still carries a value', async () => {
    const manual = ledgerRows(page).filter({ has: page.locator(`[title="${MANUAL_TITLE}"]`) })
    const count = await manual.count()
    expect(count, 'no hand-valued holding on the dashboard to guard').toBeGreaterThan(0)

    for (let index = 0; index < count; index += 1) {
      const cells = manual.nth(index).locator('td')
      await expect(cells.nth(2)).toHaveText('—')
      await expect(cells.nth(3)).toHaveText('—')
      const value = await readMoney(cells.nth(4))
      expect(value.amount).not.toBe(0)
    }
  })

  await test.step('the stale badges match the stale count in the footnote', async () => {
    const footnote = await stat(page, 'Holdings').footnote.innerText()
    const staleCount = Number(/(\d+) stale/.exec(footnote)?.[1] ?? -1)
    expect(staleCount).toBeGreaterThanOrEqual(0)

    const badges = ledgerRows(page).locator(`[title^="${STALE_TITLE}"]`)
    const listedAll =
      (await ledger(page)
        .getByRole('link', { name: /more holdings?$/ })
        .count()) === 0
    if (listedAll) {
      await expect(badges).toHaveCount(staleCount)
    } else {
      expect(await badges.count()).toBeLessThanOrEqual(staleCount)
    }

    if (staleCount > 0) {
      await expect(netWorthStat(page).footnote).toContainText('out of date, oldest from')
      await expect(netWorthStat(page).footnote.getByTitle('at an old price')).toContainText(
        `${staleCount} holding`,
      )
    }
  })
})
