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
  contributionOf,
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

/**
 * What each group adds to the page total. A group of nothing but debt shows the balance
 * owed as a positive figure — the dashboard's convention — so its contribution is negated.
 */
async function contributionsOf(page: Page): Promise<readonly number[]> {
  const headers = openGroupHeaders(page)
  const count = await headers.count()
  return await Promise.all(
    Array.from({ length: count }, async (_unused, index) => {
      const header = headers.nth(index)
      const { amount } = await readMoney(subtotalOf(header))
      return await contributionOf(header, amount)
    }),
  )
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

  test('the liability category states the balance owed, positive and marked as owed', async () => {
    const { page } = world()
    await page.goto('/holdings?group=category')

    const liability = openGroupHeaders(page).filter({ hasText: 'Liability' })
    const owed = SEEDED.find((holding) => holding.owed)?.amount ?? 0
    const shown = await readMoney(subtotalOf(liability))

    expect(shown.amount).toBeCloseTo(owed, 2)
    await expect(liability.getByText('owed', { exact: true })).toBeVisible()
    expect(await contributionOf(liability, shown.amount)).toBeCloseTo(-owed, 2)
  })

  test('a liability row reads owed where an asset row states its share', async () => {
    const { page } = world()
    await page.goto('/holdings?group=category')
    const groups = page.getByRole('region').filter({ has: page.locator('tbody tr') })
    const count = await groups.count()
    expect(count).toBeGreaterThan(0)

    let owedRows = 0
    for (let index = 0; index < count; index += 1) {
      const weights = await groups.nth(index).locator('tbody tr td:last-child').allInnerTexts()
      const shares = weights
        .map((text) => /(-?[\d.]+)%/.exec(text.trim()))
        .flatMap((match) => (match === null ? [] : [Number(match[1])]))
      owedRows += weights.filter((text) => text.trim() === 'owed').length
      if (shares.length === weights.length && shares.length > 0) {
        expect(Math.abs(sum(shares) - 100)).toBeLessThan(0.2)
      }
    }

    expect(owedRows).toBe(SEEDED.filter((holding) => holding.owed).length)
  })
})
