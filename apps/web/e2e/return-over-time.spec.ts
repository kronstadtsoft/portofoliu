import { expect, test } from './support/fixtures'
import { createMarketFixtures, runTeardown } from './support/market-fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

const day = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10)

const daily = (closeOn: (daysAgo: number) => number) =>
  Object.fromEntries(Array.from({ length: 900 }, (_, ago) => [day(ago), closeOn(ago)]))

/** 100 until 200 days ago, and then a steady rise that ends at 150. */
const rising = (ago: number) => (ago > 200 ? 100 : 150 - ago / 4) + Math.sin(ago / 5) * (ago && 3)

test('a member sees how the investments did over each period, beside an index', async ({
  browser,
  playwright,
}) => {
  const owner = await ownerContext(playwright)
  const market = createMarketFixtures(owner)
  const tenants: Tenant[] = []
  try {
    const run = String(Date.now())
    const tenant = await createTenant(playwright, owner, 'over-time', run)
    tenants.push(tenant)
    const symbol = `T${run.slice(-9)}`
    const now = new Date().toISOString()
    await market.seedPrice({
      symbol,
      price: 150,
      currency: 'EUR',
      source: 'yahoo',
      fetchedAt: now,
      checkedAt: now,
    })
    const share = await createDoc(tenant.api, 'holdings', {
      name: 'Rail company',
      kind: 'stock',
      valuation: 'price-feed',
      symbol,
      quantity: 110,
    })
    const flat = await createDoc(tenant.api, 'holdings', {
      name: 'Rented flat',
      kind: 'real-estate',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 900, currency: 'EUR' },
    })
    // Most of the money goes in late, which moves the money-weighted return and not this one.
    for (const [holding, ago, quantity, amount] of [
      [share, 700, 10, 1000],
      [share, 20, 100, 14_500],
      [flat, 500, 1, 800],
    ] as const) {
      await createDoc(tenant.api, 'transactions', {
        holding,
        type: 'buy',
        date: day(ago),
        quantity,
        amount,
        currency: 'EUR',
        changesHolding: false,
      })
    }
    const page = await tenantPage(browser, tenant)
    const shown = page.getByRole('region', { name: 'Over time' })

    await page.goto('/return')
    await expect(shown).toContainText('No holding has daily prices to follow yet')

    await market.seed('price-history', { symbol, currency: 'EUR', days: daily(rising) })
    for (const [series, last] of [
      ['all-world', 120],
      ['world', 90],
    ] as const) {
      await market.seed('market-history', {
        series,
        days: daily((ago) => last + ((100 - last) * Math.min(ago, 300)) / 300),
      })
    }
    await page.reload()
    const table = shown.getByRole('table', { name: 'Return over each period' })
    await expect(table.getByRole('row', { name: /^1 year/u })).toContainText('+20.0%')
    await expect(table.getByRole('row', { name: /^From the start/u })).toContainText('a year')
    await expect(table.getByRole('row', { name: /^3 years/u })).toHaveCount(0)
    await expect(shown.getByRole('img', { name: /^1 year: Your investments \+/u })).toBeVisible()

    // The choice of an index stays when the period changes.
    await shown.getByRole('link', { name: 'MSCI World' }).click()
    await expect(table.getByRole('row', { name: /^1 year/u })).toContainText('−10.0%')
    await shown.getByRole('link', { name: 'From the start' }).click()
    await expect(page).toHaveURL(/period=all&index=world/u)
    await expect(shown.getByRole('img', { name: /^From the start/u })).toBeVisible()
    await expect(table).toContainText('MSCI World')

    // Pointing at a day shows the figures of that day.
    const chart = shown.getByRole('img')
    const last = await shown.locator('figcaption').textContent()
    await chart.hover({ position: { x: 40, y: 40 } })
    await expect(shown.locator('figcaption')).not.toHaveText(last ?? '')
    await page.screenshot({ path: test.info().outputPath('desktop.png'), fullPage: true })

    // So does a keyboard, one day at a time.
    const days = shown.getByRole('slider', { name: 'Day on the chart' })
    await page.mouse.move(0, 0)
    await days.focus()
    await expect(shown.locator('figcaption')).toHaveText(last ?? '')
    await days.press('ArrowLeft')
    await expect(shown.locator('figcaption')).not.toHaveText(last ?? '')
    await expect(days).toHaveAttribute('aria-valuetext', /Your investments \+.*MSCI World −/u)

    // What has no daily prices is named.
    await shown.getByText('1 holding is not in these figures').click()
    await expect(shown.getByRole('link', { name: 'Rented flat' })).toBeVisible()

    await page.setViewportSize({ width: 375, height: 800 })
    const spill = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(spill).toBe(0)
    await page.screenshot({ path: test.info().outputPath('phone.png'), fullPage: true })
    await page.context().close()

    // The stored symbols say what others hold, so a stranger finds none of them.
    const stranger = await createTenant(playwright, owner, 'over-time-other', run)
    tenants.push(stranger)
    await createDoc(stranger.api, 'holdings', {
      name: 'Another company',
      kind: 'stock',
      valuation: 'price-feed',
      symbol: `U${run.slice(-9)}`,
      quantity: 1,
    })
    const answer = await stranger.api.get(`/api/price-history?where[symbol][equals]=${symbol}`)
    expect(await answer.text()).not.toContain(symbol)
    expect(await (await stranger.api.get('/api/price-history')).text()).not.toContain(symbol)
  } finally {
    await runTeardown([
      ...tenants.map((tenant) => () => destroyTenant(owner, tenant)),
      () => market.cleanup(),
      () => owner.dispose(),
    ])
  }
})
