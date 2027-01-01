import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'
import { fieldError } from './support/views'

const MONTH = '2027-03'

const DAY = `${MONTH}-10`

const HOLDING = 'Scratch position'

const TITLE = 'Scratch earnings'

const SUBJECT_ERROR = 'Earnings events belong to something — link a holding or a research note.'

interface World {
  readonly owner: APIRequestContext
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

test.describe.configure({ mode: 'serial' })

test.describe('calendar events in the app', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'events', String(Date.now()))
    const account = await createDoc(tenant.api, 'accounts', {
      name: `${tenant.marker} account`,
      type: 'broker',
      currency: 'EUR',
    })
    await createDoc(tenant.api, 'holdings', {
      name: HOLDING,
      account,
      kind: 'stock',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 1000, currency: 'EUR' },
    })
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

  test('an empty calendar says so and offers the first event', async () => {
    const page = here()
    await page.goto('/calendar')
    await expect(page.getByText('No events yet')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Add event' }).first()).toBeVisible()
  })

  test('the day cell opens the form on that day', async () => {
    const page = here()
    await page.goto(`/calendar?month=${MONTH}`)
    await page.getByRole('link', { name: `Add an event on ${DAY}` }).click()

    await expect(page).toHaveURL(`/calendar/new?date=${DAY}`)
    await expect(page.getByLabel('Date')).toHaveValue(DAY)
  })

  test('an earnings event without a subject is refused where the subject goes', async () => {
    const page = here()
    await page.goto(`/calendar/new?date=${DAY}`)
    await page.getByLabel('Title').fill(TITLE)
    await page.getByLabel('Type').selectOption('earnings')
    await page.getByRole('button', { name: 'Add event' }).click()

    await expect(fieldError(page, SUBJECT_ERROR)).toBeVisible()
    await expect(page).toHaveURL(`/calendar/new?date=${DAY}`)
    await expect(page.getByLabel('Title')).toHaveValue(TITLE)
  })

  test('linking a holding saves it into the month it belongs to', async () => {
    const page = here()
    await page.getByLabel('Link to').selectOption({ label: HOLDING })
    await page.getByRole('button', { name: 'Add event' }).click()

    await expect(page).toHaveURL(new RegExp(`/calendar\\?month=${MONTH}&saved=added&id=\\d+`))
    await expect(page.getByText(`Added ${TITLE}.`)).toBeVisible()
    await expect(page.getByTitle(`Earnings — ${TITLE}`)).toBeVisible()
  })

  test('the grid entry opens its own edit page, where done is a checkbox', async () => {
    const page = here()
    await page.goto(`/calendar?month=${MONTH}`)
    await page.getByTitle(`Earnings — ${TITLE}`).click()
    await expect(page).toHaveURL(/\/calendar\/\d+\/edit/)
    await expect(page.getByLabel('Link to')).toHaveValue(/^holding:\d+$/)

    await page.getByLabel('Title').fill(`${TITLE} (confirmed)`)
    await page.getByLabel('Done').check()
    await page.getByRole('button', { name: 'Save event' }).click()

    await expect(page.getByText(`Updated ${TITLE} (confirmed).`)).toBeVisible()
    await expect(page.getByTitle(`Earnings — ${TITLE} (confirmed)`)).toBeVisible()
  })

  test('the event goes for good behind a second confirmation', async () => {
    const page = here()
    await page.getByTitle(`Earnings — ${TITLE} (confirmed)`).click()
    await expect(page.getByRole('checkbox', { name: 'Done' })).toBeChecked()
    await page.getByText('Delete this event').click()
    await page.getByRole('button', { name: 'Yes, delete it' }).click()

    await expect(page).toHaveURL(`/calendar?month=${MONTH}&saved=deleted`)
    await expect(page.getByText('Deleted the event.')).toBeVisible()
    await expect(page.getByTitle(/^Earnings — Scratch earnings/)).toHaveCount(0)
  })

  test('marking a repeating event done adds the next one, once', async () => {
    const page = here()
    const on = (day: string) => page.goto(`/calendar?month=${day.slice(0, 7)}`)
    await page.goto('/calendar/new?date=2030-01-31')
    await page.getByLabel('Title').fill('Read the thesis again')
    await page.getByLabel('Type').selectOption('checkpoint')
    await page.getByLabel('Repeats').selectOption({ label: 'Every 3 months' })
    await page.getByRole('button', { name: 'Add event' }).click()
    await expect(page.getByText('Every 3 months')).toBeVisible()

    const toggle = page.getByRole('button', { name: 'Done — Read the thesis again' })
    await toggle.first().click()
    await on('2030-04-30')
    const cell = page.getByRole('link', { name: /Read the thesis again/u })
    await expect(cell.first()).toBeVisible()

    const { docs } = await (
      await world().tenant.api.get(
        '/api/events?where[title][equals]=Read the thesis again&sort=date',
      )
    ).json()
    expect(docs).toMatchObject([
      { date: '2030-01-31T00:00:00.000Z', done: true },
      { date: '2030-04-30T00:00:00.000Z', done: false, repeats: 'quarterly', type: 'checkpoint' },
    ])
    for (const done of [false, true]) {
      await world().tenant.api.patch(`/api/events/${docs[0].id}`, { data: { done } })
    }
    const again = await world().tenant.api.get(
      '/api/events?where[title][equals]=Read the thesis again',
    )
    expect((await again.json()).totalDocs).toBe(2)
  })
})
