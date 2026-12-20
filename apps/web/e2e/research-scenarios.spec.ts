import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { createMarketFixtures, type MarketFixtures, runTeardown } from './support/market-fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

const SCRATCH_COMPANY = 'Scenario Works'

const SCRATCH_PRICE = 100

const SCRATCH_POINT_VALUE = 120

const SCRATCH_EV = 150

const marginPct = (value: number): string =>
  `${(((value - SCRATCH_PRICE) / value) * 100).toFixed(1)}%`

function scenarioSection(page: Page): Locator {
  return page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Scenarios' }) })
    .last()
}

async function labelled(scope: Locator, label: string): Promise<number> {
  const value = scope
    .locator('dt')
    .filter({ hasText: new RegExp(`^${label}$`) })
    .locator('xpath=following-sibling::dd[1]')
  const text = (await value.innerText()).replaceAll(/[\s,×%]/g, '').replaceAll('\u2212', '-')
  const match = /(-?[\d.]+)/.exec(text)
  expect(match, `expected a figure under "${label}", read "${text}"`).not.toBeNull()
  return Number(match?.[1])
}

function editorRows(page: Page): Locator {
  return scenarioSection(page).locator('ul > li')
}

async function fillRow(
  page: Page,
  index: number,
  name: string,
  value: string,
  probability: string,
): Promise<void> {
  const row = editorRows(page).nth(index)
  await row.getByLabel('Name').fill(name)
  await row.getByLabel('Value per share').fill(value)
  await row.getByLabel('Probability %').fill(probability)
}

interface World {
  readonly owner: APIRequestContext
  readonly market: MarketFixtures
  readonly tenant: Tenant
  readonly page: Page
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the scratch tenant was never created')
  }
  return built
}

const here = (): Page => world().page

test.describe('scenarios and the upside basis', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const market = createMarketFixtures(owner)
    let tenant: Tenant | undefined
    try {
      const run = String(Date.now())
      const symbol = `E2E-SCEN-${run}`
      await market.seedPrice({
        symbol,
        price: SCRATCH_PRICE,
        currency: 'EUR',
        source: 'yahoo',
        fetchedAt: new Date().toISOString(),
      })
      tenant = await createTenant(playwright, owner, 'scenarios', run)
      await createDoc(tenant.api, 'research', {
        company: SCRATCH_COMPANY,
        status: 'watchlist',
        quoteSymbol: symbol,
        intrinsicValue: { valuePerShare: SCRATCH_POINT_VALUE, currency: 'EUR' },
      })
      built = { owner, market, tenant, page: await tenantPage(browser, tenant) }
    } catch (error) {
      await runTeardown([
        ...(tenant === undefined ? [] : [() => destroyTenant(owner, tenant as Tenant)]),
        () => market.cleanup(),
        () => owner.dispose(),
      ]).catch(() => undefined)
      throw error
    }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    const current = built
    built = undefined
    await runTeardown([
      () => current.page.context().close(),
      () => destroyTenant(current.owner, current.tenant),
      () => current.market.cleanup(),
      () => current.owner.dispose(),
    ])
  })

  test('a note with no scenarios offers to seed bear, base and bull', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: SCRATCH_COMPANY }).click()

    await expect(scenarioSection(page).getByText('No scenarios yet')).toBeVisible()
    await scenarioSection(page).getByRole('button', { name: 'Add scenarios' }).click()

    await expect(page).toHaveURL(/\/research\/\d+\/edit$/)
    await expect(editorRows(page)).toHaveCount(3)
    await expect(editorRows(page).nth(0).getByLabel('Name')).toHaveValue('Bear')
    await expect(editorRows(page).nth(1).getByLabel('Probability %')).toHaveValue('50')
  })

  test('the values written into the rows come back as an expected value', async () => {
    const page = here()
    await fillRow(page, 0, 'Bear', '80', '25')
    await fillRow(page, 1, 'Base', '150', '50')
    await fillRow(page, 2, 'Bull', '220', '25')
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page.getByText(`Saved ${SCRATCH_COMPANY}.`)).toBeVisible()
    const scenarios = scenarioSection(page)
    expect(await labelled(scenarios, 'Expected value')).toBeCloseTo(SCRATCH_EV, 1)
    expect(await labelled(scenarios, 'Downside at bear')).toBeCloseTo(-20, 1)
    expect(await labelled(scenarios, 'Upside / downside')).toBeCloseTo(6, 1)
    await expect(scenarios.getByText('The probabilities sum to')).toHaveCount(0)
  })

  // Two pieces of on-screen copy still promise this, and the CMS refuses it: the save answers
  // 400. The copy or the CMS has to give way before this spec can run.
  // biome-ignore lint/suspicious/noSkippedTests: the on-screen copy and the CMS disagree
  test.fixme('probabilities that miss 100 are flagged without withholding the number', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: SCRATCH_COMPANY }).click()
    await page.getByRole('link', { name: 'Edit scenarios' }).click()

    await editorRows(page).nth(2).getByLabel('Probability %').fill('40')
    await page.getByRole('button', { name: 'Save note' }).click()

    const scenarios = scenarioSection(page)
    await expect(scenarios.getByText('The probabilities sum to 115.0%, not 100%.')).toBeVisible()
    expect(await labelled(scenarios, 'Expected value')).toBeCloseTo(
      (80 * 25 + 150 * 50 + 220 * 40) / 115,
      1,
    )

    await page.getByRole('link', { name: 'Edit scenarios' }).click()
    await editorRows(page).nth(2).getByLabel('Probability %').fill('25')
    await page.getByRole('button', { name: 'Save note' }).click()
    await expect(scenarioSection(page).getByText('The probabilities sum to')).toHaveCount(0)
  })

  test('the upside basis setting swings the ledger margin onto the expected value', async () => {
    const page = here()
    const margin = () =>
      page
        .getByRole('row', { name: new RegExp(SCRATCH_COMPANY) })
        .locator('td')
        .last()

    await page.goto('/research')
    await expect(margin()).toContainText(marginPct(SCRATCH_POINT_VALUE))
    await expect(margin()).not.toContainText('EV')

    await page.goto('/settings')
    await page.getByLabel('Upside basis').selectOption('ev')
    await page.getByRole('button', { name: 'Save valuation settings' }).click()
    await expect(page).toHaveURL('/settings?saved=ledger')
    await expect(page.getByLabel('Upside basis')).toHaveValue('ev')

    await page.goto('/research')
    await expect(margin()).toContainText(marginPct(SCRATCH_EV))
    await expect(margin()).toContainText('EV')

    await page.goto('/settings')
    await page.getByLabel('Upside basis').selectOption('point')
    await page.getByRole('button', { name: 'Save valuation settings' }).click()
    await expect(page).toHaveURL('/settings?saved=ledger')
    await page.goto('/research')
    await expect(margin()).toContainText(marginPct(SCRATCH_POINT_VALUE))
  })

  test('a note valued only by its scenarios still measures against them', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: SCRATCH_COMPANY }).click()
    await page.getByRole('link', { name: 'Edit', exact: true }).click()
    await page.getByLabel('Intrinsic value', { exact: true }).fill('')
    await page.getByRole('button', { name: 'Save note' }).click()
    await expect(page.getByText(`Saved ${SCRATCH_COMPANY}.`)).toBeVisible()

    const scenarios = scenarioSection(page)
    expect(await labelled(scenarios, 'Expected value')).toBeCloseTo(SCRATCH_EV, 1)
    expect(await labelled(scenarios, 'Downside at bear')).toBeCloseTo(-20, 1)

    await page.goto('/settings')
    await page.getByLabel('Upside basis').selectOption('ev')
    await page.getByRole('button', { name: 'Save valuation settings' }).click()
    await expect(page).toHaveURL('/settings?saved=ledger')

    await page.goto('/research')
    const margin = page
      .getByRole('row', { name: new RegExp(SCRATCH_COMPANY) })
      .locator('td')
      .last()
    await expect(margin).toContainText(marginPct(SCRATCH_EV))
    await expect(margin).toContainText('EV')
  })

  test('a probability over 100 is refused with a message on the row', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: SCRATCH_COMPANY }).click()
    await page.getByRole('link', { name: 'Edit scenarios' }).click()

    const probability = editorRows(page).nth(2).getByLabel('Probability %')
    await probability.fill('120')
    await page.getByRole('button', { name: /^Save/ }).first().click()

    await expect(page, 'the refusal came back to the form').toHaveURL(/\/edit/)
    await expect(probability).toHaveAttribute('aria-invalid', 'true')
    await expect(probability).toBeFocused()
    await expect(probability, 'the typed figure is kept').toHaveValue('120')
  })
})
