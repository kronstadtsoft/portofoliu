import { expect, test } from './support/fixtures'
import { createDoc, createTenant, destroyTenant, ownerContext, tenantPage } from './support/tenants'

test('a calendar link shows the events, and stops when replaced or turned off', async ({
  browser,
  playwright,
  request,
}) => {
  const owner = await ownerContext(playwright)
  const tenant = await createTenant(playwright, owner, 'feed', String(Date.now()))
  try {
    await createDoc(tenant.api, 'events', {
      title: 'Review the plan',
      date: '2027-01-15T00:00:00.000Z',
      type: 'checkpoint',
      notes: 'a private note',
    })
    const page = await tenantPage(browser, tenant)
    const link = page.locator('code', { hasText: '/calendar-feed/' })

    await page.goto('/calendar')
    await page.getByRole('link', { name: 'make a calendar link' }).click()
    await page.getByRole('button', { name: 'Create a link' }).click()
    const first = (await link.textContent()) ?? ''

    const feed = await request.get(first)
    expect(feed.status()).toBe(200)
    expect(feed.headers()['content-type']).toContain('text/calendar')
    const file = await feed.text()
    expect(file).toContain('SUMMARY:Review the plan')
    expect(file).toContain('DTSTART;VALUE=DATE:20270115')
    expect(file).not.toContain('private note')

    await page.getByRole('button', { name: 'Replace the link' }).click()
    await expect(link).not.toHaveText(first)
    const second = (await link.textContent()) ?? ''
    expect((await request.get(first)).status()).toBe(404)
    expect((await request.get(second)).status()).toBe(200)

    await page.getByRole('button', { name: 'Turn the link off' }).click()
    await expect(page.getByText('The calendar link no longer works.')).toBeVisible()
    expect((await request.get(second)).status()).toBe(404)
    await page.context().close()
  } finally {
    await destroyTenant(owner, tenant)
    await owner.dispose()
  }
})
