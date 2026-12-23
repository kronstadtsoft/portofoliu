import { expect, type Locator, type Page } from '@playwright/test'

export function landingHeadline(page: Page): Locator {
  return page.getByRole('heading', { level: 1, name: 'A ledger of one’s own.' })
}

export function studioCredit(page: Page): Locator {
  return page.getByRole('link', {
    name: 'Built by Kronstadtsoft (opens in a new tab)',
    exact: true,
  })
}

export function stat(page: Page, label: string): { value: Locator; footnote: Locator } {
  const anchor = page.locator('p').filter({ hasText: new RegExp(`^${label}$`) })
  return {
    value: anchor.locator('xpath=following-sibling::p[1]'),
    footnote: anchor.locator('xpath=following-sibling::p[2]'),
  }
}

export function netWorthStat(page: Page): { value: Locator; footnote: Locator } {
  const figure = page.getByRole('region', { name: 'Net worth' }).locator('p')
  return { value: figure.first(), footnote: figure.nth(1) }
}

export function holdingsTotal(page: Page): Locator {
  return page.locator('xpath=//span[normalize-space(.)="Total"]/following-sibling::span[1]')
}

/** The open holdings table: every account or category is a row group in it. */
function openHoldings(page: Page): Locator {
  return page.getByRole('table', { name: /^Holdings by (account|category)$/ })
}

/** Each group's first row: its name, then its subtotal in the Value column. */
export function openGroupHeaders(page: Page): Locator {
  return openHoldings(page).locator('tbody > tr[data-group="head"]')
}

export function subtotalOf(header: Locator): Locator {
  return header.locator('td:nth-last-child(2)')
}

export function openGroupSubtotals(page: Page): Locator {
  return subtotalOf(openGroupHeaders(page))
}

export function openGroupTitles(page: Page): Locator {
  return openHoldings(page).locator('tbody th:visible h2')
}

export function alertsSection(page: Page): Locator {
  return page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Alerts' }) })
    .last()
}

export function alertRows(page: Page): Locator {
  return alertsSection(page).locator('ul > li')
}

export function alertRow(page: Page, sentence: string): Locator {
  return alertRows(page).filter({ hasText: sentence })
}

export const ADD_ALERT_RULE = 'Add an alert rule'

export async function openSection(page: Page, summary: string): Promise<void> {
  const toggle = page.locator('summary', { hasText: summary })
  if ((await page.locator('details', { has: toggle }).getAttribute('open')) === null) {
    await toggle.click()
  }
}

/** A refusal is shown twice on purpose: in the notice above the form and under the field it
 * names. This is the copy under the field. */
export function fieldError(page: Page, message: string): Locator {
  return page.locator('[id$="-error"]', { hasText: message })
}

/**
 * Waits until React listens on the element. The server sends the page first, and a press on a
 * control that only the script answers is lost before that.
 */
export async function untilLive(control: Locator): Promise<void> {
  await expect
    .poll(() =>
      control.evaluate((node) => Object.keys(node).some((key) => key.startsWith('__reactProps$'))),
    )
    .toBe(true)
}
