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
import {
  ADD_ALERT_RULE,
  alertRow,
  alertRows,
  alertsSection,
  fieldError,
  openSection,
} from './support/views'

const WATCHED = 'Alert Works'

const ZONELESS = 'Unzoned Watch Co'

const UNQUOTED = 'Offline Watch Co'

const QUOTE = 100

const ZONE_RULE = 'Alerts when the price enters the buy zone.'

const ABOVE_RULE = 'Alerts when the price crosses above 120.00 EUR.'

const NOTHING_WATCHED = 'Nothing is watched on this note yet.'

const NEEDS_CURRENCY =
  'The "Crosses below a price" rule compares a price, so it needs the currency that price is ' +
  'quoted in.'

const DUPLICATE = 'That alert is already on this note.'

const DELETE_NOTE = 'Alerts it already sent stay in the inbox'

const NO_SYMBOL = 'This note carries no symbol, so there is no price to watch it against.'

const NO_ZONE_YET = 'Write a buy zone first and this alert can watch the price against it.'

const NO_ZONE_LEFT =
  'There is no buy zone on this note, so this alert has nothing to compare a price against.'

function zoneButton(page: Page): Locator {
  return alertsSection(page).getByRole('button', {
    name: 'Alert me when it enters the buy zone',
  })
}

interface World {
  readonly owner: APIRequestContext
  readonly market: MarketFixtures
  readonly tenant: Tenant
  readonly page: Page
  readonly watched: number
  readonly zoneless: number
  readonly unquoted: number
  readonly fired: string
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the scratch tenant was never created')
  }
  return built
}

const here = (): Page => world().page

test.describe('price alerts and the dashboard inbox', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const market = createMarketFixtures(owner)
    let tenant: Tenant | undefined
    try {
      const run = String(Date.now())
      const symbol = `E2E-ALERT-${run}`
      await market.seedPrice({
        symbol,
        price: QUOTE,
        currency: 'EUR',
        source: 'yahoo',
        fetchedAt: new Date().toISOString(),
      })
      tenant = await createTenant(playwright, owner, 'alerts', run)
      const valued = { valuePerShare: 150, currency: 'EUR' }
      const watched = await createDoc(tenant.api, 'research', {
        company: WATCHED,
        status: 'watchlist',
        quoteSymbol: symbol,
        intrinsicValue: valued,
        buyZone: { low: 60, high: 80, currency: 'EUR' },
      })
      const zoneless = await createDoc(tenant.api, 'research', {
        company: ZONELESS,
        status: 'watchlist',
        quoteSymbol: symbol,
        intrinsicValue: valued,
      })
      const unquoted = await createDoc(tenant.api, 'research', {
        company: UNQUOTED,
        status: 'watchlist',
        intrinsicValue: valued,
      })
      built = {
        owner,
        market,
        tenant,
        page: await tenantPage(browser, tenant),
        watched,
        zoneless,
        unquoted,
        fired: `${symbol} entered the buy zone at 100.00 EUR`,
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

  test('a note watching nothing says what an alert would do', async () => {
    const page = here()
    await page.goto(`/research/${world().watched}`)

    await expect(alertsSection(page).getByText(NOTHING_WATCHED)).toBeVisible()
    await expect(alertRows(page)).toHaveCount(0)
    await expect(zoneButton(page)).toBeVisible()
  })

  test('the one-click button starts watching the buy zone, and then stops offering itself', async () => {
    const page = here()
    await zoneButton(page).click()

    await expect(alertRow(page, ZONE_RULE)).toContainText('at most once a week')
    await expect(alertRow(page, ZONE_RULE)).toContainText('has not fired yet')
    await expect(zoneButton(page), 'the note already carries the buy-zone rule').toHaveCount(0)
    await expect(alertsSection(page).getByText(NOTHING_WATCHED)).toHaveCount(0)
  })

  test('a threshold rule written into the inline form joins the list as a sentence', async () => {
    const page = here()
    await openSection(page, ADD_ALERT_RULE)
    await page.getByLabel('Rule').selectOption('crosses-above')
    await page.getByLabel('Threshold').fill('120')
    await page.getByLabel('Currency').selectOption('EUR')
    await page.getByLabel('Cooldown, hours').fill('24')
    await page.getByRole('button', { name: 'Add rule' }).click()

    await expect(alertRow(page, ABOVE_RULE)).toContainText('at most once a day')
    await expect(alertRows(page)).toHaveCount(2)
  })

  test('a price rule with no currency chosen is refused on the field', async () => {
    const page = here()
    await openSection(page, ADD_ALERT_RULE)
    await page.getByLabel('Rule').selectOption('crosses-below')
    await page.getByLabel('Threshold').fill('50')
    await page.getByLabel('Currency').selectOption('')
    await page.getByRole('button', { name: 'Add rule' }).click()

    await expect(fieldError(page, NEEDS_CURRENCY)).toBeVisible()
    await expect(alertRows(page), 'nothing was written').toHaveCount(2)
  })

  test('the same rule at the same number twice is refused as a duplicate', async () => {
    const page = here()
    await page.goto(`/research/${world().watched}`)
    await openSection(page, ADD_ALERT_RULE)
    await page.getByLabel('Rule').selectOption('crosses-above')
    await page.getByLabel('Threshold').fill('120')
    await page.getByLabel('Currency').selectOption('EUR')
    await page.getByRole('button', { name: 'Add rule' }).click()

    await expect(alertsSection(page).getByRole('alert')).toHaveText(DUPLICATE)
    await expect(alertRows(page)).toHaveCount(2)
  })

  test('pausing an alert says so on the row, and resuming puts it back', async () => {
    const page = here()
    await alertRow(page, ABOVE_RULE).getByRole('button', { name: 'Pause' }).click()

    await expect(alertRow(page, ABOVE_RULE)).toContainText('paused')
    await expect(alertRow(page, ZONE_RULE), 'only the paused row says so').not.toContainText(
      'paused',
    )

    await alertRow(page, ABOVE_RULE).getByRole('button', { name: 'Resume' }).click()
    await expect(alertRow(page, ABOVE_RULE)).not.toContainText('paused')
  })

  test('deleting goes through the disclosure, and takes only the rule it belongs to', async () => {
    const page = here()
    const row = alertRow(page, ABOVE_RULE)
    await expect(
      row.getByRole('button', { name: 'Delete', exact: true }),
      'the confirmation opens from a summary element, which is no button',
    ).toHaveCount(0)

    await row.getByText('Delete', { exact: true }).click()
    await expect(row.getByText(DELETE_NOTE)).toBeVisible()
    await row.getByRole('button', { name: 'Yes, delete this alert' }).click()

    await expect(alertRows(page)).toHaveCount(1)
    await expect(alertRow(page, ZONE_RULE)).toBeVisible()
  })

  test('a note with no quote symbol has nothing to watch, and says why', async () => {
    const page = here()
    await page.goto(`/research/${world().unquoted}`)

    await expect(alertsSection(page).getByText(NO_SYMBOL)).toBeVisible()
    await expect(alertsSection(page).getByText(ADD_ALERT_RULE)).toHaveCount(0)
    await expect(zoneButton(page)).toHaveCount(0)
  })

  test('a note with no buy zone still takes threshold rules, and says the zone rule needs one', async () => {
    const page = here()
    await page.goto(`/research/${world().zoneless}`)

    await expect(alertsSection(page).getByText(NO_ZONE_YET)).toBeVisible()
    await expect(zoneButton(page)).toHaveCount(0)
    await expect(alertsSection(page).getByText(ADD_ALERT_RULE)).toBeVisible()
  })

  test('a zone removed under a live buy-zone alert leaves the alert saying so', async () => {
    const page = here()
    await page.goto(`/research/${world().watched}/edit`)
    await page.getByLabel('Zone low').fill('')
    await page.getByLabel('Zone high').fill('')
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page.getByText(`Saved ${WATCHED}.`)).toBeVisible()
    await expect(alertRow(page, ZONE_RULE)).toContainText(NO_ZONE_LEFT)
  })

  test('the dashboard carries no alert card while nothing is unacknowledged', async () => {
    const page = here()
    await page.goto('/')

    await expect(page.getByRole('heading', { name: 'Net worth' })).toBeVisible()
    await expect(page.getByRole('main').getByText('Alerts', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Acknowledge' })).toHaveCount(0)
  })

  test('an event the worker writes lands in the inbox, and acknowledging clears it', async () => {
    const page = here()
    await createDoc(world().owner, 'alert-events', {
      owner: world().tenant.id,
      firedAt: new Date().toISOString(),
      message: world().fired,
      price: QUOTE,
      currency: 'EUR',
    })

    await page.goto('/')
    await expect(
      page.getByText(world().fired),
      'the inbox renders the sentence stored when the rule fired',
    ).toBeVisible()
    await expect(page.getByText('just now')).toBeVisible()

    await page.getByRole('button', { name: 'Acknowledge' }).click()
    await expect(page.getByText(world().fired)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Acknowledge' })).toHaveCount(0)
  })
})
