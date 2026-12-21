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
import { fieldError } from './support/views'

const ZONED = 'Zone Works'

const INSIDE = 'Deep Value Co'

const UNZONED = 'Unzoned Co'

const REFUSED = 'Refusal Co'

const QUOTE = 100

const FIRST_VALUE = 150

const RAISED_VALUE = '180'

const ZONE_LOW = '60'

const ZONE_HIGH = '80'

const GAP = '\u221225.0%'

const RATIONALE = 'A third under the appraised value, and never above twelve times owner earnings.'

const LOW_ABOVE_HIGH = 'The low edge of the buy zone must not sit above the high edge.'

const NEEDS_CURRENCY = 'A buy zone needs a currency'

const STALE = 'The valuation has moved since this zone was written.'

const STALE_QUIET = `${STALE} The buy zone alert does not fire until the zone is written again.`

const CONFIRMED = 'The zone now carries the current valuation. The buy zone alert is live again.'

const ZONE_COLUMN = 5

function zoneSection(page: Page): Locator {
  return page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Buy zone' }) })
    .last()
}

function ledgerRows(page: Page): Locator {
  return page.getByRole('table', { name: 'Research notes' }).locator('tbody tr')
}

function zoneCell(page: Page, company: string): Locator {
  return page
    .getByRole('row', { name: new RegExp(company) })
    .locator('td')
    .nth(ZONE_COLUMN)
}

function currencySelect(page: Page): Locator {
  return page.locator('select[name="buyZone.currency"]')
}

interface World {
  readonly owner: APIRequestContext
  readonly market: MarketFixtures
  readonly tenant: Tenant
  readonly page: Page
  readonly zoned: number
  readonly refused: number
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the scratch tenant was never created')
  }
  return built
}

const here = (): Page => world().page

test.describe('buy zones on a research note', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const market = createMarketFixtures(owner)
    let tenant: Tenant | undefined
    try {
      const run = String(Date.now())
      const symbol = `E2E-ZONE-${run}`
      await market.seedPrice({
        symbol,
        price: QUOTE,
        currency: 'EUR',
        source: 'yahoo',
        fetchedAt: new Date().toISOString(),
      })
      tenant = await createTenant(playwright, owner, 'zones', run)
      const valued = { valuePerShare: FIRST_VALUE, currency: 'EUR' }
      const zoned = await createDoc(tenant.api, 'research', {
        company: ZONED,
        status: 'watchlist',
        quoteSymbol: symbol,
        intrinsicValue: valued,
      })
      await createDoc(tenant.api, 'research', {
        company: INSIDE,
        status: 'watchlist',
        quoteSymbol: symbol,
        intrinsicValue: valued,
        buyZone: { low: 90, high: 120, currency: 'EUR' },
      })
      await createDoc(tenant.api, 'research', {
        company: UNZONED,
        status: 'watchlist',
        quoteSymbol: symbol,
        intrinsicValue: valued,
      })
      const refused = await createDoc(tenant.api, 'research', {
        company: REFUSED,
        status: 'watchlist',
        intrinsicValue: valued,
      })
      built = { owner, market, tenant, page: await tenantPage(browser, tenant), zoned, refused }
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

  test('a note with no zone says so, and its empty state opens the editor', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: ZONED }).click()

    await expect(zoneSection(page).getByText('No buy zone written yet')).toBeVisible()
    await zoneSection(page).getByRole('link', { name: 'Write one' }).click()

    await expect(page).toHaveURL(/\/research\/\d+\/edit$/)
  })

  test('the zone written into the note comes back as a band, a figure and its rationale', async () => {
    const page = here()
    await page.getByLabel('Zone low').fill(ZONE_LOW)
    await page.getByLabel('Zone high').fill(ZONE_HIGH)
    await currencySelect(page).selectOption('EUR')
    await page.getByLabel('Why this range').fill(RATIONALE)
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page.getByText(`Saved ${ZONED}.`)).toBeVisible()
    const zone = zoneSection(page)
    await expect(zone.getByText('Price vs zone')).toBeVisible()
    await expect(
      zone.getByText(GAP),
      'the price sits a quarter above the high edge of the zone',
    ).toBeVisible()
    await expect(zone).toContainText('Buy zone')
    await expect(zone).toContainText('60.00')
    await expect(zone).toContainText('80.00')
    await expect(zone).toContainText('Latest price')
    await expect(zone).toContainText('100.00')
    await expect(zone).toContainText(RATIONALE)
  })

  test('a low edge above the high edge is refused with the reason on the zone', async () => {
    const page = here()
    await page.goto(`/research/${world().refused}/edit`)
    await page.getByLabel('Zone low').fill('120')
    await page.getByLabel('Zone high').fill('100')
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page, 'the refusal came back to the form, not to an error page').toHaveURL(
      /\/research\/\d+\/edit$/,
    )
    await expect(fieldError(page, LOW_ABOVE_HIGH)).toBeVisible()
  })

  test('a zone with edges and no currency is refused rather than stored uncomparable', async () => {
    const page = here()
    await page.goto(`/research/${world().refused}/edit`)
    await page.getByLabel('Zone low').fill('50')
    await page.getByLabel('Zone high').fill('70')
    await currencySelect(page).evaluate((node) => {
      if (node instanceof HTMLSelectElement) {
        node.selectedIndex = -1
      }
    })
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page).toHaveURL(/\/research\/\d+\/edit$/)
    await expect(
      fieldError(page, NEEDS_CURRENCY),
      'the picker offers no empty currency, so the select is blanked to prove the server refuses it',
    ).toBeVisible()
  })

  test('the ledger reports the distance to the zone, and sorts by it', async () => {
    const page = here()
    await page.goto('/research')

    await expect(zoneCell(page, ZONED)).toHaveText(GAP)
    await expect(zoneCell(page, INSIDE)).toHaveText('In zone')
    await expect(zoneCell(page, UNZONED), 'a note with no zone leaves the cell blank').toHaveText(
      '—',
    )

    await page.getByRole('link', { name: 'Vs zone' }).click()
    await expect(page).toHaveURL(/sort=-zone/)
    await expect(ledgerRows(page).nth(0)).toContainText(INSIDE)
    await expect(ledgerRows(page).nth(1)).toContainText(ZONED)

    await page.getByRole('link', { name: 'Vs zone' }).click()
    await expect(page).toHaveURL(/sort=zone/)
    await expect(ledgerRows(page).nth(0)).toContainText(ZONED)
    await expect(ledgerRows(page).nth(1)).toContainText(INSIDE)
  })

  test('a valuation that moves under the zone makes it stale, and silences the zone alert', async () => {
    const page = here()
    await createDoc(world().tenant.api, 'alerts', {
      rule: 'enters-buy-zone',
      research: world().zoned,
    })

    await page.goto(`/research/${world().zoned}/edit`)
    await page.getByLabel('Intrinsic value', { exact: true }).fill(RAISED_VALUE)
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page.getByText(`Saved ${ZONED}.`)).toBeVisible()
    await expect(
      zoneSection(page).getByText(STALE_QUIET),
      'the zone still names the valuation it was derived from, which has moved',
    ).toBeVisible()
  })

  test('confirming the zone clears the staleness and says the alert is live again', async () => {
    const page = here()
    await page.goto(`/research/${world().zoned}`)
    await zoneSection(page).getByRole('button', { name: 'Confirm the zone' }).click()

    await expect(page).toHaveURL(/\?saved=confirmed$/)
    await expect(page.getByText(CONFIRMED)).toBeVisible()
    await expect(zoneSection(page).getByText(STALE)).toHaveCount(0)
    await expect(
      zoneSection(page).getByText(GAP),
      'confirming restamps the valuation and leaves the edges where they were',
    ).toBeVisible()
  })
})
