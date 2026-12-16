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

const SEEDED_TITLE = 'Investment methodology'

const FIRST_HEADING = 'Purpose'

const ADDED_LINE = 'Own eight to twelve businesses, never more.'

const SECOND_TITLE = 'Methodology, 2027 revision'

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

async function policyIds(tenant: Tenant): Promise<readonly number[]> {
  const response = await tenant.api.get('/api/policies?depth=0&limit=100')
  expect(response.ok(), `listing policies answered ${response.status()}`).toBe(true)
  const { docs } = (await response.json()) as { docs?: readonly { id: number }[] }
  return (docs ?? []).map((doc) => doc.id)
}

test.describe.configure({ mode: 'serial' })

test.describe('the methodology document', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const run = String(Date.now())
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'policy', run)
    const other = await createTenant(playwright, owner, 'policy-b', run)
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

  test('a new account is seeded one current document, and deleting it leaves the empty state', async () => {
    const page = here()
    await page.goto('/policy')
    await expect(page.getByRole('heading', { level: 1, name: SEEDED_TITLE })).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: FIRST_HEADING })).toBeVisible()

    for (const id of await policyIds(world().tenant)) {
      const removed = await world().tenant.api.delete(`/api/policies/${id}`)
      expect(removed.ok(), `deleting policy ${id} answered ${removed.status()}`).toBe(true)
    }

    await page.goto('/policy')
    await expect(page.getByText('Nothing written yet')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start from the skeleton' })).toBeVisible()
  })

  test('the empty state writes the skeleton and it reads back as the current document', async () => {
    const page = here()
    await page.goto('/policy')
    await page.getByRole('button', { name: 'Start from the skeleton' }).click()

    await expect(page).toHaveURL('/policy')
    await expect(page.getByRole('heading', { level: 1, name: SEEDED_TITLE })).toBeVisible()
    for (const heading of ['Purpose', 'Principles', 'Sell rules', 'Review cadence']) {
      await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible()
    }
  })

  test('editing through the textarea keeps the headings intact', async () => {
    const page = here()
    await page.goto('/policy')
    await page.getByRole('link', { name: 'Edit' }).click()
    await expect(page).toHaveURL(/\/policy\/\d+\/edit$/)

    const body = page.getByLabel('Document')
    await expect(body).toHaveValue(/^## Purpose\n\n/)
    await body.fill(`${await body.inputValue()}\n\n### Concentration\n\n${ADDED_LINE}`)
    await page.getByRole('button', { name: 'Save document' }).click()

    await expect(page).toHaveURL('/policy')
    await expect(page.getByRole('heading', { level: 2, name: 'Purpose' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 3, name: 'Concentration' })).toBeVisible()
    await expect(page.getByText(ADDED_LINE)).toBeVisible()

    await page.getByRole('link', { name: 'Edit' }).click()
    await expect(page.getByLabel('Document')).toHaveValue(/### Concentration/)
  })

  test('saving a second document as current archives the first', async () => {
    const page = here()
    const second = await createDoc(world().tenant.api, 'policies', {
      title: SECOND_TITLE,
      status: 'draft',
    })

    await page.goto(`/policy/${second}/edit`)
    await page.getByLabel('Status').selectOption('current')
    await page.getByRole('button', { name: 'Save document' }).click()

    await expect(page).toHaveURL('/policy')
    await expect(page.getByRole('heading', { level: 1, name: SECOND_TITLE })).toBeVisible()
    await expect(page.getByText('Other documents')).toBeVisible()
    await expect(page.getByText(/Investment methodology\s*Archived/)).toBeVisible()
  })

  test('history lists the saved versions and compare sets two side by side', async () => {
    const page = here()
    await page.goto('/policy')
    await page
      .getByRole('listitem')
      .filter({ hasText: SEEDED_TITLE })
      .getByRole('link', { name: 'History' })
      .click()
    await expect(page).toHaveURL(/\/policy\/\d+\/history$/)
    await expect(page.getByRole('listitem')).not.toHaveCount(0)

    await page.getByRole('link', { name: 'Compare' }).first().click()
    await expect(page).toHaveURL(/\/policy\/\d+\/compare\?a=\d+&b=\d+$/)
    await expect(page.getByLabel('Left')).toBeVisible()
    await expect(page.getByLabel('Right')).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Purpose' })).toHaveCount(2)
  })

  test('another tenant can read neither the document nor its versions', async () => {
    const [mine] = await policyIds(world().tenant)
    expect(typeof mine, 'the scratch tenant owns no policy').toBe('number')

    const document = await world().other.api.get(`/api/policies/${mine}?depth=1`)
    expect(document.status(), `policies/${mine} was readable by the other tenant`).toBe(404)
    expect(await document.text()).not.toContain(world().tenant.marker)

    const versions = await world().other.api.get(
      `/api/policies/versions?depth=1&limit=100&where[parent][equals]=${mine}`,
    )
    const body = await versions.text()
    expect(body, "the versions endpoint leaked another tenant's document").not.toContain(ADDED_LINE)
    expect(body).not.toContain(world().tenant.marker)
    if (versions.ok()) {
      const { docs } = JSON.parse(body) as { docs?: readonly unknown[] }
      expect(docs ?? [], 'the versions endpoint returned another tenant’s rows').toEqual([])
    }
  })
})
