import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { tinyPdf } from './support/pdf'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'
import { openSection } from './support/views'

const RESEARCH_NOTE = 'Scratch artifact note'

const ARTIFACT_TYPE = 'DCF model'

const ARTIFACT_YEAR = '2026'

const ARTIFACT_NOTES = 'Uploaded by the e2e suite; deleted again in teardown.'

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

test.describe('a document on a research note', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'artifacts', String(Date.now()))
    await createDoc(tenant.api, 'research', { company: RESEARCH_NOTE, status: 'watchlist' })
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

  test('uploads, downloads back byte for byte, and is then removed', async () => {
    const { page, tenant } = world()
    const filename = `e2e-artifact-${Date.now()}.pdf`
    const bytes = tinyPdf(filename)

    await page.goto('/research')
    await page.getByRole('link', { name: RESEARCH_NOTE }).click()
    await expect(page.getByRole('heading', { level: 1, name: RESEARCH_NOTE })).toBeVisible()

    const documents = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Documents' }) })
      .last()
    await expect(documents.locator('li')).toHaveCount(0)

    await openSection(page, 'Attach a document')
    await documents
      .locator('input[type="file"]')
      .setInputFiles({ name: filename, mimeType: 'application/pdf', buffer: bytes })
    await documents.getByLabel('Type').selectOption({ label: ARTIFACT_TYPE })
    await documents.getByLabel('Year').fill(ARTIFACT_YEAR)
    await documents.getByLabel('Notes').fill(ARTIFACT_NOTES)
    await documents.getByRole('button', { name: 'Attach document' }).click()

    await expect(page.getByText(`Attached the document to ${RESEARCH_NOTE}.`)).toBeVisible()
    const link = documents.getByRole('link', { name: filename })
    await expect(link).toBeVisible()
    await expect(documents.locator('li')).toHaveCount(1)
    await expect(documents).toContainText(ARTIFACT_TYPE)
    await expect(documents).toContainText(ARTIFACT_YEAR)
    await expect(documents).toContainText(ARTIFACT_NOTES)

    const href = await link.getAttribute('href')
    const id = /^\/artifacts\/(\d+)\/file$/.exec(href ?? '')?.[1]
    expect(id, `unexpected artifact href: ${href}`).toBeDefined()

    const download = await page.request.get(`/artifacts/${id}/file?download=1`)
    expect(download.status()).toBe(200)
    expect(download.headers()['content-type']).toBe('application/octet-stream')
    expect(download.headers()['content-disposition']).toContain('attachment')
    expect(download.headers()['cache-control']).toContain('no-store')
    expect(Buffer.compare(await download.body(), bytes)).toBe(0)

    await documents.getByLabel(`Delete ${filename}`).click()
    await documents.getByRole('button', { name: 'Yes, delete it' }).click()
    await expect(page.getByText(`Deleted a document from ${RESEARCH_NOTE}.`)).toBeVisible()
    expect((await tenant.api.get(`/api/artifacts/${id}`)).status()).toBe(404)
    await expect(documents.getByRole('link', { name: filename })).toHaveCount(0)
    await expect(documents.locator('li')).toHaveCount(0)
  })
})

test.describe('without a session', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('the file proxy hands out nothing', async ({ request }) => {
    const response = await request.get('/artifacts/1/file', { maxRedirects: 0 })
    expect(response.status()).toBe(302)
    expect(response.headers()['location']).toContain('/login')
    expect(response.headers()['content-type'] ?? '').not.toContain('application/pdf')
  })
})
