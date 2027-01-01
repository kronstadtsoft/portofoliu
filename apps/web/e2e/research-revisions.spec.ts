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

const SCRATCH_COMPANY = 'Revision Works'

const DAY_MS = 86_400_000

// The page compares today's price with the one 30 days before, and loads 40 days back.
const EARLIER_DAYS = 35

const FIRST_VALUE = 100

const RAISES = [
  { value: '120', reason: 'Backlog converted faster than modelled' },
  { value: '145', reason: '' },
  { value: '170', reason: 'Pricing power held through the renewal cycle' },
] as const

function timelineSection(page: Page): Locator {
  return page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Valuation timeline' }) })
    .last()
}

function revisionRows(page: Page): Locator {
  return timelineSection(page).locator('ul > li')
}

async function saveValuation(page: Page, value: string, reason: string): Promise<void> {
  await page.goto('/research')
  await page.getByRole('link', { name: SCRATCH_COMPANY }).click()
  await page.getByRole('link', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Intrinsic value', { exact: true }).fill(value)
  await page.getByLabel('Revision note').fill(reason)
  await page.getByRole('button', { name: 'Save note' }).click()
  await expect(page.getByText(`Saved ${SCRATCH_COMPANY}.`)).toBeVisible()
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

test.describe('the valuation revision timeline', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const market = createMarketFixtures(owner)
    let tenant: Tenant | undefined
    try {
      const run = String(Date.now())
      const symbol = `E2E-REV-${run}`
      for (const [daysAgo, price] of [
        [EARLIER_DAYS, 50],
        [1, 84],
      ] as const) {
        await market.seedPrice({
          symbol,
          price,
          currency: 'EUR',
          source: 'yahoo',
          fetchedAt: new Date(Date.now() - daysAgo * DAY_MS).toISOString(),
        })
      }
      tenant = await createTenant(playwright, owner, 'revisions', run)
      await createDoc(tenant.api, 'research', {
        company: SCRATCH_COMPANY,
        status: 'watchlist',
        quoteSymbol: symbol,
        intrinsicValue: { valuePerShare: FIRST_VALUE, currency: 'EUR' },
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

  test('a note valued once says the valuation has not moved', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: SCRATCH_COMPANY }).click()
    await expect(timelineSection(page).getByText('The valuation has not moved yet')).toBeVisible()
  })

  test('each saved valuation change becomes a revision carrying its own reason', async () => {
    const page = here()
    for (const raise of RAISES) {
      await saveValuation(page, raise.value, raise.reason)
    }

    const rows = revisionRows(page)
    await expect(rows).toHaveCount(RAISES.length + 1)
    await expect(rows.nth(0)).toContainText(RAISES[2].reason)
    await expect(rows.nth(2)).toContainText(RAISES[0].reason)
  })

  test('a revision saved without a reason says so rather than borrowing the last one', async () => {
    const page = here()
    const skipped = revisionRows(page).nth(1)
    await expect(skipped).toContainText('145')
    await expect(skipped).toContainText('No reason given')
  })

  test('the revision note field never carries a previous reason back into the form', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: SCRATCH_COMPANY }).click()
    await page.getByRole('link', { name: 'Edit', exact: true }).click()
    await expect(page.getByLabel('Revision note')).toHaveValue('')
  })

  test('a value written straight to the ledger without a reason does not keep the last one', async () => {
    const { tenant } = world()
    const note = await createDoc(tenant.api, 'research', {
      company: 'Borrowed Reason',
      intrinsicValue: { valuePerShare: 10, currency: 'EUR' },
      revisionReason: 'First look',
    })
    const write = async (data: object): Promise<unknown> => {
      const answer = await tenant.api.patch(`/api/research/${note}?depth=0`, { data })
      expect(answer.ok()).toBe(true)
      return ((await answer.json()) as { doc: { revisionReason: unknown } }).doc.revisionReason
    }

    expect(await write({ status: 'owned' })).toBe('First look')
    expect(await write({ intrinsicValue: { valuePerShare: 12, currency: 'EUR' } })).toBeNull()
  })

  test('a valuation that keeps chasing a rising price is pointed out, and the setting silences it', async () => {
    const page = here()
    const notice = timelineSection(page).getByText('has been tracking the price')

    await page.goto('/research')
    await page.getByRole('link', { name: SCRATCH_COMPANY }).click()
    await expect(notice).toBeVisible()

    await page.goto('/settings')
    await page.getByLabel('Point out a valuation that keeps following the price').uncheck()
    await page.getByRole('button', { name: 'Save valuation settings' }).click()
    await expect(page).toHaveURL('/settings?saved=ledger')

    await page.goto('/research')
    await page.getByRole('link', { name: SCRATCH_COMPANY }).click()
    await expect(notice).toHaveCount(0)
    await expect(revisionRows(page)).toHaveCount(RAISES.length + 1)

    await page.goto('/settings')
    await page.getByLabel('Point out a valuation that keeps following the price').check()
    await page.getByRole('button', { name: 'Save valuation settings' }).click()
    await expect(page).toHaveURL('/settings?saved=ledger')
  })

  test('raising the streak threshold above the run silences the notice too', async () => {
    const page = here()
    await page.goto('/settings')
    await page
      .getByLabel('Say the valuation is tracking the price after (revisions)')
      .fill(String(RAISES.length + 1))
    await page.getByRole('button', { name: 'Save valuation settings' }).click()
    await expect(page).toHaveURL('/settings?saved=ledger')

    await page.goto('/research')
    await page.getByRole('link', { name: SCRATCH_COMPANY }).click()
    await expect(timelineSection(page).getByText('has been tracking the price')).toHaveCount(0)
  })
})
