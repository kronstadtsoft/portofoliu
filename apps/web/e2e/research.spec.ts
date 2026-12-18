import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { stat } from './support/views'

const WITH_BULL_CASE = 'ASML Holding'

const WITHOUT_BULL_CASE = 'Banca Transilvania'

const MARGIN_TOLERANCE = 0.06

const MONEY_IN_TEXT = /([-\u2212]?[\d,]+\.\d{2})\s*[A-Z]{3}$/

function rows(page: Page) {
  return page.getByRole('table', { name: 'Research notes' }).locator('tbody tr')
}

async function counts(page: Page): Promise<{ shown: number; total: number }> {
  const text = (
    await page
      .locator('header span')
      .filter({ hasText: /notes$/ })
      .innerText()
  ).trim()
  const narrowed = /^(\d+) of (\d+) notes$/.exec(text)
  if (narrowed !== null) {
    return { shown: Number(narrowed[1]), total: Number(narrowed[2]) }
  }
  const all = /^(\d+) notes$/.exec(text)
  expect(all, `unexpected note count: ${text}`).not.toBeNull()
  return { shown: Number(all?.[1]), total: Number(all?.[1]) }
}

async function moneyIn(page: Page, label: string): Promise<number> {
  const line = page
    .locator('span')
    .filter({ hasText: new RegExp(`^${label}`) })
    .first()
  const match = MONEY_IN_TEXT.exec((await line.innerText()).replaceAll(/\s+/g, ' ').trim())
  expect(match, `expected an amount next to "${label}"`).not.toBeNull()
  return Number((match?.[1] ?? '').replaceAll(',', '').replace('\u2212', '-'))
}

test('the list renders every seeded note', async ({ page }) => {
  await page.goto('/research')
  await expect(page.getByRole('heading', { level: 1, name: 'Research' })).toBeVisible()

  const { shown, total } = await counts(page)
  expect(total).toBeGreaterThanOrEqual(2)
  expect(shown).toBe(total)
  await expect(rows(page)).toHaveCount(total)

  for (const company of [WITH_BULL_CASE, WITHOUT_BULL_CASE]) {
    await expect(rows(page).getByRole('link', { name: company })).toBeVisible()
  }
})

test('a tablet, where the sortable columns fold away, still sorts by every key', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 900 })
  await page.goto('/research')
  const sort = page.getByLabel('Sort by')
  await expect(sort).toBeVisible()
  const keys = await sort
    .locator('option')
    .evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value.replace(/^-/u, '')),
    )
  expect(new Set(keys)).toEqual(new Set(['company', 'score', 'return', 'zone', 'margin']))
  await sort.selectOption('-zone')
  await expect(page).toHaveURL(/sort=-zone/u)
  await expect(page.getByRole('link', { name: 'Vs zone' })).toBeHidden()
})

test('a sort picked before the page is ready is applied once it is', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 })
  let release = (): void => undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\/app\/root\.tsx|\/assets\/root-/u, async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/research', { waitUntil: 'commit' })
  const sort = page.getByLabel('Sort by')
  await sort.selectOption('-margin')
  await expect(page).not.toHaveURL(/sort=/u)
  release()
  await expect(page).toHaveURL(/sort=-margin/u)
})

test('the status filter narrows the list', async ({ page }) => {
  await page.goto('/research')
  const { total } = await counts(page)

  const filters = page.getByRole('navigation', { name: 'Filter by status' })
  await filters.getByRole('link', { name: 'Owned' }).click()
  await expect(page).toHaveURL(/status=owned/)

  await expect(rows(page)).not.toHaveCount(total)

  const filtered = await counts(page)
  expect(filtered.total).toBe(total)
  expect(filtered.shown).toBeLessThan(total)
  expect(filtered.shown).toBeGreaterThan(0)
  await expect(rows(page)).toHaveCount(filtered.shown)
  const statuses = await rows(page).locator('td:nth-child(2)').allInnerTexts()
  expect([...new Set(statuses.map((text) => text.trim()))]).toEqual(['Owned'])

  await filters.getByRole('link', { name: 'All' }).click()
  await expect(rows(page)).toHaveCount(total)
})

test('the text search narrows the list', async ({ page }) => {
  await page.goto('/research')
  const { total } = await counts(page)

  await page.getByPlaceholder('Company or ticker').fill('asml')
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page).toHaveURL(/q=asml/)

  await expect(rows(page).getByRole('link', { name: WITH_BULL_CASE })).toBeVisible()
  await expect(rows(page).getByRole('link', { name: WITHOUT_BULL_CASE })).toHaveCount(0)

  const filtered = await counts(page)
  expect(filtered.shown).toBeLessThan(total)
  expect(filtered.shown).toBeGreaterThan(0)

  await page.getByPlaceholder('Company or ticker').fill('zzzz-no-such-company')
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByText('No notes match these filters')).toBeVisible()
})

test('a note reads through to its thesis and margin of safety', async ({ page }) => {
  await page.goto('/research')
  await page.getByRole('link', { name: WITH_BULL_CASE }).click()

  await expect(page).toHaveURL(/\/research\/\d+$/)
  await expect(page.getByRole('heading', { level: 1, name: WITH_BULL_CASE })).toBeVisible()

  const thesis = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Thesis' }) })
    .last()
  await expect(thesis).toBeVisible()
  expect((await thesis.innerText()).replace('Thesis', '').trim().length).toBeGreaterThan(40)

  const margin = stat(page, 'Margin of safety')
  const shown = Number(
    /([-\u2212]?[\d.]+)%/.exec(await margin.value.innerText())?.[1]?.replace('\u2212', '-'),
  )
  const price = await moneyIn(page, 'Latest price')
  const value = await moneyIn(page, 'Intrinsic value')
  expect(value).toBeGreaterThan(0)
  expect(Math.abs(((value - price) / value) * 100 - shown)).toBeLessThan(MARGIN_TOLERANCE)
})

test('a note with no bull case omits the section instead of leaving it blank', async ({ page }) => {
  await page.goto('/research')
  await page.getByRole('link', { name: WITHOUT_BULL_CASE }).click()
  await expect(page.getByRole('heading', { level: 1, name: WITHOUT_BULL_CASE })).toBeVisible()

  await expect(page.getByRole('heading', { name: 'Bull case' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Bear case' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Thesis' })).toBeVisible()

  await page.goto('/research')
  await page.getByRole('link', { name: WITH_BULL_CASE }).click()
  await expect(page.getByRole('heading', { name: 'Bull case' })).toBeVisible()
})
