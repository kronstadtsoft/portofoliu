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

const QUALITY = 'Quality compounder'

const DOWNSIDE = 'Downside-first'

const OWN_NAME = 'Special situations'

const OWN_ITEM = 'Is the catalyst dated?'

const RENAMED_ITEM = 'Is the catalyst dated, and by whom?'

const COMPANY = 'Checklist Test Co'

const SHARED_LABEL = 'Insider alignment'

const EVIDENCE = 'Founder holds a fifth of the shares.'

interface World {
  readonly owner: APIRequestContext
  readonly tenant: Tenant
  readonly other: Tenant
  readonly page: Page
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the scratch tenants were never created')
  }
  return built
}

const here = (): Page => world().page

const field = (page: Page, name: string) => page.locator(`[name="${name}"]`)

async function templateIds(tenant: Tenant): Promise<readonly number[]> {
  const response = await tenant.api.get('/api/checklist-templates?depth=0&limit=100')
  expect(response.ok(), `listing templates answered ${response.status()}`).toBe(true)
  const { docs } = (await response.json()) as { docs?: readonly { id: number }[] }
  return (docs ?? []).map((doc) => doc.id)
}

async function clearTemplates(tenant: Tenant): Promise<void> {
  for (const id of await templateIds(tenant)) {
    const removed = await tenant.api.delete(`/api/checklist-templates/${id}`)
    expect(removed.ok(), `deleting template ${id} answered ${removed.status()}`).toBe(true)
  }
}

async function checklistRows(page: Page): Promise<readonly string[]> {
  await page.locator('[name^="checklist."][name$=".label"]').first().waitFor()
  const labels = await page.locator('[name^="checklist."][name$=".label"]').all()
  return Promise.all(labels.map((row) => row.inputValue()))
}

test.describe.configure({ mode: 'serial' })

test.describe('checklist templates', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const run = String(Date.now())
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'templates', run)
    const other = await createTenant(playwright, owner, 'templates-b', run)
    built = { owner, tenant, other, page: await tenantPage(browser, tenant) }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    await built.page.context().close()
    await destroyTenant(built.owner, built.tenant)
    await destroyTenant(built.owner, built.other)
    await built.owner.dispose()
  })

  test('a new account is seeded both starters, and deleting them leaves the empty state', async () => {
    const page = here()
    await page.goto('/templates')
    await expect(page.getByRole('link', { name: QUALITY })).toBeVisible()
    await expect(page.getByRole('link', { name: DOWNSIDE })).toBeVisible()

    await clearTemplates(world().tenant)

    await page.goto('/templates')
    await expect(page.getByText('Nothing defined yet')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add the starter templates' })).toBeVisible()
  })

  test('the empty state adds both starters in one action', async () => {
    const page = here()
    await page.goto('/templates')
    await page.getByRole('button', { name: 'Add the starter templates' }).click()

    await expect(page).toHaveURL('/templates')
    await expect(page.getByRole('link', { name: QUALITY })).toBeVisible()
    await expect(page.getByRole('link', { name: DOWNSIDE })).toBeVisible()
    expect(await templateIds(world().tenant)).toHaveLength(2)
  })

  test('a template can be written, and reads back with the items as typed', async () => {
    const page = here()
    await page.goto('/templates/new')
    await field(page, 'name').fill(OWN_NAME)
    await field(page, 'description').fill('Where the return depends on an event, not a multiple.')
    await page.getByRole('button', { name: 'Add an item' }).click()
    await field(page, 'items.0.label').fill(OWN_ITEM)
    await page.getByRole('button', { name: 'Save template' }).click()

    await expect(page).toHaveURL('/templates')
    await page.getByRole('link', { name: OWN_NAME }).click()
    await expect(page).toHaveURL(/\/templates\/\d+\/edit$/)
    await expect(field(page, 'items.0.label')).toHaveValue(OWN_ITEM)
    await expect(field(page, 'items.0.key')).toHaveValue('isTheCatalystDated')
  })

  test('editing a row keeps its key, so the ticks it carries stay attached to it', async () => {
    const page = here()
    await page.goto('/templates')
    await page.getByRole('link', { name: OWN_NAME }).click()
    await field(page, 'items.0.label').fill(RENAMED_ITEM)
    await page.getByRole('button', { name: 'Save template' }).click()

    await expect(page).toHaveURL('/templates')
    await page.getByRole('link', { name: OWN_NAME }).click()
    await expect(field(page, 'items.0.label')).toHaveValue(RENAMED_ITEM)
    await expect(field(page, 'items.0.key')).toHaveValue('isTheCatalystDated')
  })

  test('duplicating opens the copy, and deleting the copy leaves the original', async () => {
    const page = here()
    await page.goto('/templates')
    await page.getByRole('link', { name: OWN_NAME }).click()
    const original = page.url()
    await page.getByRole('button', { name: 'Duplicate' }).click()

    await expect(page).toHaveURL(/\/templates\/\d+\/edit$/)
    expect(page.url(), 'duplicating stayed on the original').not.toBe(original)
    await expect(field(page, 'name')).toHaveValue(`${OWN_NAME} (copy)`)
    await expect(field(page, 'items.0.label')).toHaveValue(RENAMED_ITEM)

    await page.getByText('Delete this template').click()
    await page.getByRole('button', { name: 'Yes, delete it' }).click()

    await expect(page).toHaveURL('/templates')
    await expect(page.getByRole('link', { name: `${OWN_NAME} (copy)` })).toHaveCount(0)
    await expect(page.getByRole('link', { name: OWN_NAME, exact: true })).toBeVisible()
  })

  test('attaching a template copies its items onto the note, unticked', async () => {
    const page = here()
    const note = await createDoc(world().tenant.api, 'research', {
      company: COMPANY,
      status: 'watchlist',
    })

    await page.goto(`/research/${note}/edit`)
    await expect(page.getByText('Nothing to answer yet')).toBeVisible()
    await field(page, 'checklistTemplate').selectOption({ label: QUALITY })
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page).toHaveURL(new RegExp(`/research/${note}(\\?saved=updated)?$`))
    await expect(page.getByRole('heading', { name: 'Checklist', exact: true })).toBeVisible()
    await expect(page.getByText(`${QUALITY} · 0 of 8 met`)).toBeVisible()
  })

  test('ticking an item and writing its evidence survives the round trip', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: COMPANY }).click()
    await page.getByRole('link', { name: 'Edit' }).first().click()

    const rows = await checklistRows(page)
    const index = rows.indexOf(SHARED_LABEL)
    expect(index, `the note carries no "${SHARED_LABEL}" row`).toBeGreaterThan(-1)

    await field(page, `checklist.${index}.checked`).check()
    await field(page, `checklist.${index}.note`).fill(EVIDENCE)
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page.getByText(`${QUALITY} · 1 of 8 met`)).toBeVisible()
    await expect(page.getByText(EVIDENCE)).toBeVisible()
  })

  test('switching template keeps the tick on the item the two share', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: COMPANY }).click()
    await page.getByRole('link', { name: 'Edit' }).first().click()
    await field(page, 'checklistTemplate').selectOption({ label: DOWNSIDE })
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page.getByText(`${DOWNSIDE} · 1 of 6 met`)).toBeVisible()
    await expect(page.getByText(EVIDENCE)).toBeVisible()
    await expect(page.getByText('Durable moat')).toHaveCount(0)
  })

  test('a free-form row can be added to a note that answers no template', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: COMPANY }).click()
    await page.getByRole('link', { name: 'Edit' }).first().click()
    await field(page, 'checklistTemplate').selectOption({ label: 'No template' })
    await page.getByRole('button', { name: 'Add an item' }).click()

    const rows = await checklistRows(page)
    const last = rows.length - 1
    await field(page, `checklist.${last}.label`).fill('A test of my own')
    await field(page, `checklist.${last}.checked`).check()
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page.getByText('2 of 7 met')).toBeVisible()
    await expect(page.getByText('A test of my own')).toBeVisible()
  })

  test('editing a template never rewrites a note that already carries its items', async () => {
    const page = here()
    const [template] = await templateIds(world().tenant)
    expect(typeof template, 'the scratch tenant owns no template').toBe('number')

    const note = await createDoc(world().tenant.api, 'research', {
      company: 'Frozen Labels Co',
      status: 'watchlist',
    })
    await page.goto(`/research/${note}/edit`)
    await field(page, 'checklistTemplate').selectOption({ label: QUALITY })
    await page.getByRole('button', { name: 'Save note' }).click()
    await expect(page.getByText(`${QUALITY} · 0 of 8 met`)).toBeVisible()

    await page.goto('/templates')
    await page.getByRole('link', { name: QUALITY }).click()
    await field(page, 'items.0.label').fill('Durable moat, restated')
    await page.getByRole('button', { name: 'Save template' }).click()

    await page.goto(`/research/${note}`)
    await expect(page.getByText(/^Durable moat — /)).toBeVisible()
    await expect(page.getByText('Durable moat, restated')).toHaveCount(0)
  })

  test('the research edit screen and settings both link to the templates screen', async () => {
    const page = here()
    await page.goto('/settings')
    await expect(page.getByRole('link', { name: 'Manage checklist templates' })).toBeVisible()

    await page.goto('/research')
    await page.getByRole('link', { name: COMPANY }).click()
    await page.getByRole('link', { name: 'Edit' }).first().click()
    await expect(page.getByRole('link', { name: 'Manage templates' })).toBeVisible()
  })

  test('another tenant can read neither the template nor its items', async () => {
    const [mine] = await templateIds(world().tenant)
    expect(typeof mine, 'the scratch tenant owns no template').toBe('number')

    const document = await world().other.api.get(`/api/checklist-templates/${mine}?depth=1`)
    expect(document.status(), `checklist-templates/${mine} was readable`).toBe(404)
    expect(await document.text()).not.toContain(world().tenant.marker)

    const listed = await world().other.api.get('/api/checklist-templates?depth=1&limit=200')
    expect(listed.ok(), `listing answered ${listed.status()}`).toBe(true)
    const body = await listed.text()
    expect(body, 'the list leaked another tenant’s template').not.toContain(
      'Durable moat, restated',
    )

    const refused = await world().other.api.patch(`/api/checklist-templates/${mine}`, {
      data: { name: 'Taken over' },
    })
    expect(refused.ok(), 'another tenant was allowed to write the template').toBe(false)
  })
})
