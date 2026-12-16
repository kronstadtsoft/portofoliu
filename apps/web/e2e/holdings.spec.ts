import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { readMoney, sum } from './support/parse'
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

async function archivedTotal(page: Page): Promise<number> {
  const line = page.locator('p', { hasText: /net in archived accounts$/ })
  return (await line.count()) === 0 ? 0 : (await readMoney(line.first())).amount
}

const SEEDED = [
  { name: 'stock position', kind: 'stock', home: 'broker', amount: 1250.55, owed: false },
  { name: 'gold position', kind: 'gold', home: 'broker', amount: 820.2, owed: false },
  { name: 'cash position', kind: 'cash', home: 'bank', amount: 3429.25, owed: false },
  { name: 'mortgage', kind: 'liability', home: 'bank', amount: 1200.4, owed: true },
] as const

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

  for (const mode of ['account', 'category'] as const) {
    test(`group subtotals add up to the total when grouped by ${mode}`, async () => {
      const { page } = world()
      await page.goto(`/holdings?group=${mode}`)
      await expect(page.getByRole('heading', { level: 1, name: 'Holdings' })).toBeVisible()

      const total = await readMoney(holdingsTotal(page))
      const contributions = await contributionsOf(page)
      expect(contributions.length).toBeGreaterThan(0)
      expect(await amountsOf(openGroupSubtotals(page))).toHaveLength(contributions.length)

      expect(
        Math.abs(sum(contributions) + (await archivedTotal(page)) - total.amount),
      ).toBeLessThan(ROUNDING_TOLERANCE)
    })
  }

  test('the debt is subtracted from the account it sits in, never added to it', async () => {
    const { page } = world()
    await page.goto('/holdings?group=account')

    const bank = openGroupHeaders(page).filter({ hasText: 'bank' })
    const cash = SEEDED.find((holding) => holding.kind === 'cash')?.amount ?? 0
    const mortgage = SEEDED.find((holding) => holding.owed)?.amount ?? 0

    expect((await readMoney(subtotalOf(bank))).amount).toBeCloseTo(cash - mortgage, 2)
  })

  test('the liability category states the balance owed as a negative, marked as owed', async () => {
    const { page } = world()
    await page.goto('/holdings?group=category')

    const liability = openGroupHeaders(page).filter({ hasText: 'Liability' })
    const owed = SEEDED.find((holding) => holding.owed)?.amount ?? 0
    const shown = await readMoney(subtotalOf(liability))

    expect(shown.amount).toBeCloseTo(-owed, 2)
    expect(shown.formatted.startsWith('\u2212')).toBe(true)
    await expect(liability.getByText('owed', { exact: true })).toBeVisible()
  })

  test('every weight is a share of everything owned, so all of them add to 100%', async () => {
    const { page } = world()
    await page.goto('/holdings?group=category')
    const table = page.getByRole('table', { name: 'Holdings by category' })
    const percent = (texts: readonly string[]): number[] =>
      texts.flatMap((text) => {
        const match = /([\d.]+)%/u.exec(text.trim())
        return match === null ? [] : [Number(match[1])]
      })
    const rowWeights = await table
      .locator('tbody tr:not([data-group="head"]) td:last-child')
      .allInnerTexts()
    const groupWeights = await table
      .locator('tbody tr[data-group="head"] td:last-child')
      .allInnerTexts()

    expect(Math.abs(sum(percent(rowWeights)) - 100)).toBeLessThan(0.2)
    expect(Math.abs(sum(percent(groupWeights)) - 100)).toBeLessThan(0.2)
    const owedRows = rowWeights.filter((text) => text.trim() === 'owed').length
    expect(owedRows).toBe(SEEDED.filter((holding) => holding.owed).length)
  })
})
