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

const COMPANY = 'Kingspan Group'

const TAG = 'compounders'

const THESIS = 'Insulation is a regulatory tailwind.\n\nThe family still owns a fifth of it.'

const LONGER_THESIS = `${THESIS}\n\nBought back 4% of the shares last year.`

const FORMATTED_COMPANY = 'Formatted Note Co'

const FORMATTED_NOTE =
  "This section carries formatting the in-app editor can't hold yet, so it stays as written."

const UPLOAD_CAP = 'Files up to 25 MB.'

const OVERSIZE = `That file is too large. ${UPLOAD_CAP}`

const MEGABYTE = 1024 * 1024

const BOLD_LEXICAL = {
  root: {
    type: 'root',
    format: '',
    indent: 0,
    version: 1,
    direction: 'ltr',
    children: [
      {
        type: 'paragraph',
        format: '',
        indent: 0,
        version: 1,
        direction: 'ltr',
        textFormat: 0,
        children: [
          {
            type: 'text',
            text: 'Cyclical, but ',
            format: 0,
            style: '',
            mode: 'normal',
            detail: 0,
            version: 1,
          },
          {
            type: 'text',
            text: 'structurally advantaged',
            format: 1,
            style: '',
            mode: 'normal',
            detail: 0,
            version: 1,
          },
        ],
      },
    ],
  },
}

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

const ATTACH = 'Attach a document'

const here = (): Page => world().page

function documents(page: Page) {
  return page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Documents' }) })
    .last()
}

test.describe.configure({ mode: 'serial' })

test.describe('writing research in the app', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'research', String(Date.now()))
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

  test('an empty research ledger points at the first note', async () => {
    const page = here()
    await page.goto('/research')
    await expect(page.getByText('Nothing under the lens yet')).toBeVisible()
    await expect(page.getByText('Research notes are written in the CMS.')).toHaveCount(0)
    await page.getByRole('link', { name: 'Write the first note' }).click()
    await expect(page).toHaveURL('/research/new')
  })

  test('a note is filed with a tag created inline', async () => {
    const page = here()
    await page.goto('/research/new')

    await page.getByLabel('Company').fill(COMPANY)
    await page.getByLabel('Ticker').fill('KRZ.IR')
    await page.getByLabel('Status').selectOption('researching')
    await page.getByLabel('New tag').fill(TAG)
    await page.getByLabel('Description').fill('Insulated panels and boards for buildings.')
    await page.getByLabel('Thesis').fill(THESIS)
    await page.getByLabel('Intrinsic value', { exact: true }).fill('92')
    await page.getByLabel('Intrinsic value currency').selectOption('EUR')
    await page.getByLabel('Method').selectOption('dcf')
    await page.locator('[name="checklistTemplate"]').selectOption({ label: 'Quality compounder' })
    await page.getByLabel('P/E').fill('18')
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page).toHaveURL(/\/research\/\d+\?saved=added$/)
    await expect(page.getByText(`Filed ${COMPANY}.`)).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: COMPANY })).toBeVisible()
    await expect(page.getByText('Insulation is a regulatory tailwind.')).toBeVisible()
    await expect(page.getByText('The family still owns a fifth of it.')).toBeVisible()
    await expect(page.getByText(TAG)).toBeVisible()
    await expect(page.getByText('0 of 8 met')).toBeVisible()

    await page.getByRole('link', { name: 'Edit', exact: true }).click()
    await expect(page).toHaveURL(/\/research\/\d+\/edit$/)
    await page.locator('[name^="checklist."][name$=".label"]').first().waitFor()
    const labels = await page.locator('[name^="checklist."][name$=".label"]').all()
    const values = await Promise.all(labels.map((row) => row.inputValue()))
    const moat = values.indexOf('Durable moat')
    expect(moat, 'the attached template carries no "Durable moat" row').toBeGreaterThan(-1)
    await page.locator(`[name="checklist.${moat}.checked"]`).check()
    await page
      .locator(`[name="checklist.${moat}.note"]`)
      .fill('Specification lock-in with architects.')
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page.getByText('1 of 8 met')).toBeVisible()
    await expect(page.getByText('Specification lock-in with architects.')).toBeVisible()
  })

  test('the thesis round-trips through the plain-text editor', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: COMPANY }).click()
    await page.getByRole('link', { name: 'Edit', exact: true }).click()
    await expect(page).toHaveURL(/\/research\/\d+\/edit$/)

    await expect(page.getByLabel('Thesis')).toHaveValue(THESIS)
    await expect(page.getByRole('checkbox', { name: TAG })).toBeChecked()
    await expect(page.getByLabel('Intrinsic value', { exact: true })).toHaveValue('92')
    const labels = await page.locator('[name^="checklist."][name$=".label"]').all()
    const values = await Promise.all(labels.map((row) => row.inputValue()))
    const moat = values.indexOf('Durable moat')
    expect(moat, 'the note lost its "Durable moat" row').toBeGreaterThan(-1)
    await expect(page.locator(`[name="checklist.${moat}.checked"]`)).toBeChecked()

    await page.getByLabel('Thesis').fill(LONGER_THESIS)
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page.getByText(`Saved ${COMPANY}.`)).toBeVisible()
    await expect(page.getByText('Bought back 4% of the shares last year.')).toBeVisible()

    await page.getByRole('link', { name: 'Edit', exact: true }).click()
    await expect(page.getByLabel('Thesis')).toHaveValue(LONGER_THESIS)
  })

  test('a second note reuses the tag by ticking its chip', async () => {
    const page = here()
    await page.goto('/research/new')
    await page.getByLabel('Company').fill('Rotork')
    await page.getByRole('checkbox', { name: TAG }).check()
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page.getByText('Filed Rotork.')).toBeVisible()
    await expect(page.getByText(TAG)).toBeVisible()

    await page.goto('/research')
    await expect(page.getByRole('row', { name: /Rotork/ }).getByText(TAG)).toBeVisible()
  })

  test('an update joins the timeline', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: COMPANY }).click()

    await openSection(page, 'Add an update')
    await page.getByLabel('Date').fill('2026-07-15')
    await page.getByLabel('Note', { exact: true }).fill('Half-year margins held up.')
    await page.getByLabel('Price at the time').fill('74.5')
    await page.getByRole('button', { name: 'Add update' }).click()

    await expect(page.getByText(`Logged an update to ${COMPANY}.`)).toBeVisible()
    await expect(page.getByText('Half-year margins held up.')).toBeVisible()
    await expect(page.getByText('No updates logged yet.')).toHaveCount(0)
  })

  test('a document attaches, and an oversize one is refused with the new copy', async () => {
    const page = here()
    await page.goto('/research')
    await page.getByRole('link', { name: COMPANY }).click()

    const section = documents(page)
    await openSection(page, ATTACH)
    await expect(section.getByText(UPLOAD_CAP)).toBeVisible()
    await expect(section.getByText('Upload it in the CMS')).toHaveCount(0)

    const filename = `e2e-research-${Date.now()}.pdf`
    await section
      .locator('input[type="file"]')
      .setInputFiles({ name: filename, mimeType: 'application/pdf', buffer: tinyPdf(filename) })
    await section.getByLabel('Type').selectOption({ label: 'Annual report' })
    await section.getByRole('button', { name: 'Attach document' }).click()
    await expect(section.getByRole('link', { name: filename })).toBeVisible()

    await openSection(page, ATTACH)
    await section.locator('input[type="file"]').setInputFiles({
      name: 'far-too-large.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.alloc(26 * MEGABYTE),
    })
    await section.getByRole('button', { name: 'Attach document' }).click()
    await expect(page.getByText(OVERSIZE)).toBeVisible()
  })

  test('formatted prose stays as written while the rest of the note still saves', async () => {
    const page = here()
    const id = await createDoc(world().tenant.api, 'research', {
      company: FORMATTED_COMPANY,
      status: 'watchlist',
      bullCase: BOLD_LEXICAL,
    })

    await page.goto(`/research/${id}/edit`)
    await expect(page.getByText(FORMATTED_NOTE)).toBeVisible()
    await expect(page.getByLabel('Bull case')).toHaveCount(0)
    await expect(page.getByLabel('Thesis')).toBeVisible()

    await page.getByLabel('Company').fill(`${FORMATTED_COMPANY} Renamed`)
    await page.getByLabel('Thesis').fill('Written here, in plain text.')
    await page.getByRole('button', { name: 'Save note' }).click()

    await expect(page.getByText(`Saved ${FORMATTED_COMPANY} Renamed.`)).toBeVisible()
    await expect(page.getByText('Written here, in plain text.')).toBeVisible()
    await expect(page.locator('strong', { hasText: 'structurally advantaged' })).toBeVisible()
  })
})
