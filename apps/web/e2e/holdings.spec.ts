import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { numbersIn, readMoney, sum } from './support/parse'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'
import {
  holdingsTotal,
  netWorthStat,
  openGroupHeaders,
  openGroupSubtotals,
  openGroupTitles,
  subtotalOf,
} from './support/views'

const ROUNDING_TOLERANCE = 0.02

async function amountsOf(locator: Locator): Promise<readonly number[]> {
  const count = await locator.count()
  const readings = await Promise.all(
    Array.from({ length: count }, async (_unused, index) => await readMoney(locator.nth(index))),
  )
  return readings.map((reading) => reading.amount)
}

/** What each group adds to the page total: a group of nothing but debt shows a negative. */
async function contributionsOf(page: Page): Promise<readonly number[]> {
  return await amountsOf(openGroupSubtotals(page))
}

async function expectGroupsAddUp(page: Page): Promise<void> {
  const total = await readMoney(holdingsTotal(page))
  const contributions = await contributionsOf(page)
  expect(contributions.length).toBeGreaterThan(0)
  expect(Math.abs(sum(contributions) + (await archivedTotal(page)) - total.amount)).toBeLessThan(
    ROUNDING_TOLERANCE,
  )
}

async function archivedTotal(page: Page): Promise<number> {
  const line = page.locator('p', { hasText: /net in archived accounts$/ })
  return (await line.count()) === 0 ? 0 : (await readMoney(line.first())).amount
}

const percentages = (texts: readonly string[]): readonly number[] =>
  numbersIn(texts.join('\n'), /([\d.]+)%/gu)

const SEEDED = [
  { name: 'stock position', kind: 'stock', home: 'broker', amount: 1250.55, owed: false },
  { name: 'gold position', kind: 'gold', home: 'broker', amount: 820.2, owed: false },
  { name: 'cash position', kind: 'cash', home: 'bank', amount: 3429.25, owed: false },
  { name: 'mortgage', kind: 'liability', home: 'bank', amount: 1200.4, owed: true },
] as const

const CASH = SEEDED[2].amount

const MORTGAGE = SEEDED[3].amount

const SEEDED_TOTAL = sum(SEEDED.map((holding) => (holding.owed ? -holding.amount : holding.amount)))

interface World {
  readonly owner: APIRequestContext
  readonly tenant: Tenant
  readonly page: Page
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the manual-ledger tenant was never created')
  }
  return built
}

test.describe('a ledger of manual valuations only', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'grouping', String(Date.now()))
    const accounts = {
      broker: await createDoc(tenant.api, 'accounts', {
        name: `${tenant.marker} broker`,
        type: 'broker',
        currency: 'EUR',
      }),
      bank: await createDoc(tenant.api, 'accounts', {
        name: `${tenant.marker} bank`,
        type: 'bank',
        currency: 'EUR',
      }),
    }
    for (const holding of SEEDED) {
      await createDoc(tenant.api, 'holdings', {
        name: `${tenant.marker} ${holding.name}`,
        account: accounts[holding.home],
        kind: holding.kind,
        valuation: 'manual',
        quantity: 1,
        manualValue: { amount: holding.amount, currency: 'EUR' },
      })
    }
    built = { owner, tenant, page: await tenantPage(browser, tenant) }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    await built.page.context().close()
    await destroyTenant(built.owner, built.tenant)
    await built.owner.dispose()
  })

  test('both groupings render, and neither changes the total', async () => {
    const { page } = world()
    await page.goto('/holdings')
    await expect(page.getByRole('heading', { level: 1, name: 'Holdings' })).toBeVisible()

    const byAccount = await holdingsTotal(page).innerText()
    await expect(openGroupTitles(page)).toHaveCount(2)
    const accountTitles = await openGroupTitles(page).allInnerTexts()
    expect(Math.abs((await readMoney(holdingsTotal(page))).amount - SEEDED_TOTAL)).toBeLessThan(
      ROUNDING_TOLERANCE,
    )

    await page.getByRole('link', { name: 'By category' }).click()
    await expect(page).toHaveURL('/holdings?group=category')

    await expect(openGroupTitles(page)).toHaveCount(4)
    const byCategory = await holdingsTotal(page).innerText()
    const categoryTitles = await openGroupTitles(page).allInnerTexts()

    expect(byCategory).toBe(byAccount)
    expect(categoryTitles).not.toEqual(accountTitles)

    await page.getByRole('link', { name: 'By account' }).click()
    await expect(page).toHaveURL('/holdings?group=account')
    await expect(openGroupTitles(page)).toHaveText(accountTitles)
  })

  test('the grand total is the dashboard net worth, which shows whole units', async () => {
    const { page } = world()
    await page.goto('/')
    const dashboard = await readMoney(netWorthStat(page).value)

    await page.goto('/holdings')
    const holdings = await readMoney(holdingsTotal(page))

    expect(dashboard.formatted).not.toContain('.')
    expect(Math.abs(dashboard.amount - holdings.amount)).toBeLessThan(0.51)
    expect(holdings.currency).toBe(dashboard.currency)
  })

  test('by account, the groups add up and the debt is taken off its account', async () => {
    const { page } = world()
    await page.goto('/holdings?group=account')
    await expectGroupsAddUp(page)

    const bank = openGroupHeaders(page).filter({ hasText: 'bank' })
    expect((await readMoney(subtotalOf(bank))).amount).toBeCloseTo(CASH - MORTGAGE, 2)
  })

  test('by category, the groups add up, the debt reads as owed and the weights make 100%', async () => {
    const { page } = world()
    await page.goto('/holdings?group=category')
    await expectGroupsAddUp(page)

    const liability = openGroupHeaders(page).filter({ hasText: 'Liability' })
    const owed = await readMoney(subtotalOf(liability))
    expect(owed.amount).toBeCloseTo(-MORTGAGE, 2)
    expect(owed.formatted.startsWith('\u2212')).toBe(true)
    await expect(liability.getByText('owed', { exact: true })).toBeVisible()

    const table = page.getByRole('table', { name: 'Holdings by category' })
    const weightsOf = (rows: string): Promise<readonly string[]> =>
      table.locator(`tbody ${rows} td:last-child`).allInnerTexts()
    const rowWeights = await weightsOf('tr:not([data-group="head"])')
    const groupWeights = await weightsOf('tr[data-group="head"]')
    expect(Math.abs(sum(percentages(rowWeights)) - 100)).toBeLessThan(0.2)
    expect(Math.abs(sum(percentages(groupWeights)) - 100)).toBeLessThan(0.2)
    expect(rowWeights.filter((text) => text.trim() === 'owed')).toHaveLength(1)
  })
})
