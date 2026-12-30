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
    const other = await page.context().newPage()
    const link = page.locator('code', { hasText: '/feed.ics?key=' })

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

    await other.goto('/settings')
    await page.getByRole('button', { name: 'Replace the link' }).click()
    await expect(link).not.toHaveText(first)
    const second = (await link.textContent()) ?? ''
    expect((await request.get(first)).status()).toBe(404)
    expect((await request.get(second)).status()).toBe(200)

    // Each link sends an email, so a third in a minute is refused and the last one still works.
    // The limit counts by the clock's minute: when that turns here, one more click gets through.
    const refused = page.getByText('Please wait a minute before making another link.')
    let last = second
    await expect(async () => {
      await page.getByRole('button', { name: 'Replace the link' }).click()
      const replaced = link.filter({ hasNotText: last })
      await expect(refused.or(replaced)).toBeVisible()
      if (await replaced.isVisible()) {
        last = (await replaced.textContent()) ?? ''
      }
      await expect(refused).toBeVisible({ timeout: 1000 })
    }).toPass()
    expect((await request.get(last)).status()).toBe(200)

    // This tab was opened on the link before this one.
    await other.getByRole('button', { name: 'Turn the link off' }).click()
    await expect(other.getByText('The calendar link no longer works.')).toBeVisible()
    expect((await request.get(last)).status()).toBe(404)
    await page.context().close()
  } finally {
    await destroyTenant(owner, tenant)
    await owner.dispose()
  }
})
