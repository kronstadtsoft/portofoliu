import type { Locator, Page } from '@playwright/test'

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

export function openGroupSubtotals(page: Page): Locator {
  return page.locator('xpath=//header[.//h3 and not(ancestor::details)]//span[not(ancestor::span)]')
}

export function openGroupHeaders(page: Page): Locator {
  return page.locator('xpath=//header[.//h3 and not(ancestor::details)]')
}

export function subtotalOf(header: Locator): Locator {
  return header.locator('xpath=.//span[not(ancestor::span)]').first()
}

/** A group of nothing but debt states its balance positive and marks it owed. */
export async function contributionOf(header: Locator, amount: number): Promise<number> {
  const owed = await header.getByText('owed', { exact: true }).count()
  return owed === 0 ? amount : -amount
}

export function openGroupTitles(page: Page): Locator {
  return page.locator('xpath=//header[not(ancestor::details)]/div/h3')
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
