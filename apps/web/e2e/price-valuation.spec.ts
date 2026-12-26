import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { createMarketFixtures, type MarketFixtures, runTeardown } from './support/market-fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  patchDoc,
  type Tenant,
  tenantPage,
} from './support/tenants'

const HOUR_MS = 3_600_000
const STALE_NOTE = 'Stale Quote Co'
const SPLIT_HOLDING = 'Split Holding Co'
const SUSPENDED_HOLDING = 'Suspended Co'
const UNDATED_MANUAL = 'Undated Cash'
const TRIMMED_HOLDING = 'Trimmed Feed Position'
const STALE_TITLE_PREFIX = 'Stale. No refresh has succeeded since'
const SPLIT_UNDO_BLOCKED =
  'This holding’s quantity changed after the split was applied, so undoing it automatically would overwrite your later edit. Update the quantity by hand instead.'

interface World {
  readonly owner: APIRequestContext
  readonly market: MarketFixtures
  readonly tenant: Tenant
  readonly page: Page
  readonly staleNoteId: number
  readonly stalePriceId: number
  readonly splitHoldingId: number
  readonly splitSymbol: string
  readonly trimSymbolA: string
  readonly trimSymbolB: string
}

let built: World | undefined
const world = (): World => {
  if (built === undefined) {
    throw new Error('the price-valuation scratch tenant was never created')
  }
  return built
}
const here = (): Page => world().page
const dashboardRow = (page: Page, name: string): Locator =>
  page.getByRole('table', { name: 'Holdings' }).locator('tbody tr', { hasText: name })
const holdingsRow = (page: Page, name: string): Locator =>
  page.getByRole('table', { name: 'Holdings by account' }).locator('tbody tr', { hasText: name })

async function readHolding(
  api: APIRequestContext,
  id: number,
): Promise<{ readonly symbol: string | null; readonly quantity: number }> {
  const response = await api.get(`/api/holdings/${id}?depth=0`)
  expect(response.ok(), `reading holding ${id} answered ${response.status()}`).toBe(true)
  const doc = (await response.json()) as {
    readonly symbol?: string | null
    readonly quantity?: number
  }
  return { symbol: doc.symbol ?? null, quantity: doc.quantity ?? 0 }
}

test.describe('price staleness, valuation warnings, split safety, and symbol trimming', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const market = createMarketFixtures(owner)
    let tenant: Tenant | undefined
    try {
      const run = String(Date.now())
      const now = new Date()
      const nowIso = now.toISOString()
      // 48 h ago exceeds the 120-minute default staleness threshold while staying inside the
      // 7-day recent-price short-circuit window so symbolCheck never hits external providers.
      const staleIso = new Date(now.getTime() - 48 * HOUR_MS).toISOString()

      const staleSymbol = `E2E-STL-${run}`
      const splitSymbol = `E2E-SPL-${run}`
      const suspendedSymbol = `E2E-SSP-${run}`
      const trimSymbolA = `E2E-TRA-${run}`
      const trimSymbolB = `E2E-TRB-${run}`

      const seed = (symbol: string, price: number, at = nowIso) =>
        market.seedPrice({
          symbol,
          price,
          currency: 'EUR',
          source: 'yahoo',
          fetchedAt: at,
          checkedAt: at,
        })
      const stalePriceId = await seed(staleSymbol, 100, staleIso)
      const splitPriceId = await seed(splitSymbol, 50)
      await seed(suspendedSymbol, 80)
      await seed(trimSymbolA, 40)
      await seed(trimSymbolB, 60)

      tenant = await createTenant(playwright, owner, 'valuation', run)
      const broker = await createDoc(tenant.api, 'accounts', {
        name: `${tenant.marker} Broker`,
        type: 'broker',
        currency: 'EUR',
      })
      const staleNoteId = await createDoc(tenant.api, 'research', {
        company: STALE_NOTE,
        status: 'watchlist',
        quoteSymbol: staleSymbol,
        intrinsicValue: { valuePerShare: 150, currency: 'EUR' },
      })
      const splitHoldingId = await createDoc(tenant.api, 'holdings', {
        name: SPLIT_HOLDING,
        account: broker,
        kind: 'stock',
        valuation: 'price-feed',
        lifecycle: 'active',
        symbol: splitSymbol,
        quantity: 10,
        costBasis: { amount: 800, currency: 'EUR' },
      })

      await createDoc(tenant.api, 'transactions', {
        holding: splitHoldingId,
        type: 'buy',
        date: new Date(Date.now() - 100 * 86_400_000).toISOString(),
        quantity: 10,
        amount: 800,
        currency: 'EUR',
        changesHolding: false,
      })

      // Stamp the split strictly after the holding's createdAt so the split is pending for it.
      const splitHoldingResponse = await tenant.api.get(`/api/holdings/${splitHoldingId}?depth=0`)
      expect(splitHoldingResponse.ok()).toBe(true)
      const { createdAt } = (await splitHoldingResponse.json()) as { readonly createdAt?: string }
      const splitAtIso = new Date(
        Math.max(Date.now(), Date.parse(createdAt ?? nowIso)) + 5000,
      ).toISOString()
      await patchDoc(owner, 'prices', splitPriceId, { splitAt: splitAtIso, splitRatio: 2 })

      await createDoc(tenant.api, 'holdings', {
        name: SUSPENDED_HOLDING,
        account: broker,
        kind: 'stock',
        valuation: 'price-feed',
        lifecycle: 'suspended',
        symbol: suspendedSymbol,
        quantity: 5,
      })
      await createDoc(tenant.api, 'holdings', {
        name: UNDATED_MANUAL,
        account: broker,
        kind: 'cash',
        valuation: 'manual',
        quantity: 1,
        manualValue: { amount: 500, currency: 'EUR' },
      })

      built = {
        owner,
        market,
        tenant,
        page: await tenantPage(browser, tenant),
        staleNoteId,
        stalePriceId,
        splitHoldingId,
        splitSymbol,
        trimSymbolA,
        trimSymbolB,
      }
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

  test('research detail flags a stale quote when checkedAt exceeds the threshold, and clears once refreshed', async () => {
    const { owner, staleNoteId, stalePriceId } = world()
    const page = here()

    await page.goto(`/research/${staleNoteId}`)
    const flag = page.locator(`[title^="${STALE_TITLE_PREFIX}"]`)
    await expect(flag).toHaveCount(1)
    await expect(flag).toContainText('not refreshed since')

    await patchDoc(owner, 'prices', stalePriceId, { checkedAt: new Date().toISOString() })
    await page.reload()
    await expect(page.locator(`[title^="${STALE_TITLE_PREFIX}"]`)).toHaveCount(0)
  })

  test('dashboard surfaces the pending split banner plus suspended and undated manual valuation warnings', async () => {
    const { splitSymbol } = world()
    const page = here()

    await page.goto('/')
    await expect(page.getByText('Stock split to review')).toBeVisible()
    await expect(page.getByText(`${splitSymbol} split 2-for-1`)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Review on Holdings' })).toBeVisible()

    const suspended = dashboardRow(page, SUSPENDED_HOLDING)
    await expect(suspended).toContainText('trading suspended')
    await expect(suspended).toContainText('400')

    const undated = dashboardRow(page, UNDATED_MANUAL)
    await expect(undated).toContainText('undated manual value')
    await expect(undated).toContainText('500')
  })

  test('applying a split adjusts quantity, and a subsequent quantity edit blocks undo from corrupting it', async () => {
    const { splitHoldingId, splitSymbol, tenant } = world()
    const page = here()

    await page.goto('/holdings')
    await expect(
      page.getByRole('heading', { name: new RegExp(`${splitSymbol} split 2-for-1`) }),
    ).toBeVisible()

    // Ten old shares at the price of a new one is no loss: the row claims none until answered.
    await expect(holdingsRow(page, SPLIT_HOLDING)).toContainText('500.00')
    await expect(holdingsRow(page, SPLIT_HOLDING)).not.toContainText('37.5')

    await page.getByRole('button', { name: 'Make it 20' }).click()
    await expect(holdingsRow(page, SPLIT_HOLDING)).toContainText('1,000.00')
    await expect(holdingsRow(page, SPLIT_HOLDING)).toContainText('+25')
    await expect(page.getByRole('button', { name: 'Undo: back to 10' })).toBeVisible()

    // The purchase of ten old shares still explains the twenty, so the return stays.
    await page.goto(`/holdings/${splitHoldingId}/transactions`)
    await expect(page.getByRole('region', { name: 'Return' })).toContainText('+25.0%')

    // Dashboard should no longer report a pending split once applied.
    await page.goto('/')
    await expect(page.getByText('Stock split to review')).toHaveCount(0)

    // Keep a stale tab open on /holdings with the undo button still rendered.
    const staleTab = await page.context().newPage()
    try {
      await staleTab.goto('/holdings')
      await expect(staleTab.getByRole('button', { name: 'Undo: back to 10' })).toBeVisible()

      // Edit the holding's quantity separately on the main tab.
      await page.goto(`/holdings/${splitHoldingId}/edit`)
      await page.locator('#feedQuantity').fill('25')
      await page.getByRole('button', { name: 'Save holding' }).click()

      await expect(page).toHaveURL(new RegExp(`/holdings\\?saved=updated&id=${splitHoldingId}$`))
      await expect(holdingsRow(page, SPLIT_HOLDING)).toContainText('1,250.00')
      await expect(page.getByRole('button', { name: 'Undo: back to 10' })).toHaveCount(0)

      // Submitting the stale undo button must be refused and leave the edited quantity intact.
      await staleTab.getByRole('button', { name: 'Undo: back to 10' }).click()
      await expect(staleTab.getByRole('alert')).toContainText(SPLIT_UNDO_BLOCKED)

      const persisted = await readHolding(tenant.api, splitHoldingId)
      expect(persisted.quantity).toBe(25)
    } finally {
      await staleTab.close()
    }
  })

  test('creating and editing a feed holding trims symbols canonically and keeps valuation consistent', async () => {
    const { tenant, trimSymbolA, trimSymbolB } = world()
    const page = here()

    await page.goto('/holdings/new')
    await page.getByLabel('Name').fill(TRIMMED_HOLDING)
    await page.getByLabel('Kind').selectOption('stock')
    await expect(page.getByRole('radio', { name: 'Priced by feed' })).toBeChecked()
    await page.getByLabel('Symbol').fill(`  ${trimSymbolA}  `)
    await page.locator('#feedQuantity').fill('5')
    await page.getByRole('button', { name: 'Add holding' }).click()

    await expect(page).toHaveURL(/\/holdings\?saved=added&id=\d+$/)
    const createdId = Number(new URL(page.url()).searchParams.get('id'))
    expect(Number.isInteger(createdId) && createdId > 0).toBe(true)

    const createdRow = holdingsRow(page, TRIMMED_HOLDING)
    await expect(createdRow).toContainText(trimSymbolA)
    await expect(createdRow).toContainText('200.00')
    expect((await readHolding(tenant.api, createdId)).symbol).toBe(trimSymbolA)

    await page.goto(`/holdings/${createdId}/edit`)
    await expect(page.getByLabel('Symbol')).toHaveValue(trimSymbolA)
    await page.getByLabel('Symbol').fill(`   ${trimSymbolB}   `)
    await page.getByRole('button', { name: 'Save holding' }).click()

    await expect(page).toHaveURL(new RegExp(`/holdings\\?saved=updated&id=${createdId}$`))
    const updatedRow = holdingsRow(page, TRIMMED_HOLDING)
    await expect(updatedRow).toContainText(trimSymbolB)
    await expect(updatedRow).toContainText('300.00')
    expect((await readHolding(tenant.api, createdId)).symbol).toBe(trimSymbolB)

    await page.goto('/')
    await expect(dashboardRow(page, TRIMMED_HOLDING)).toContainText('300')
  })
})
