import { expect, test } from './support/fixtures'
import {
  createDoc,
  deleteDoc,
  ownerContext,
  TENANT_EMAIL_DOMAIN,
  TENANT_PASSWORD,
} from './support/tenants'
import { landingHeadline } from './support/views'

const NO_SESSION = { cookies: [], origins: [] }

test.describe('without a session', () => {
  test.use({ storageState: NO_SESSION })

  test('the dashboard redirects to the landing page', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL('/welcome')
    await expect(landingHeadline(page)).toBeVisible()
  })

  test('a deep link redirects and remembers where it was going', async ({ page }) => {
    await page.goto('/research')
    await expect(page).toHaveURL('/login?next=%2Fresearch')
  })

  test('the _routes data-loader bypass is closed', async ({ request }) => {
    const response = await request.get('/holdings.data?_routes=routes%2Fholdings')
    const body = await response.text()

    expect(body).toContain('SingleFetchRedirect')
    expect(body).toContain('/login')
    for (const leak of ['baseCurrency', 'subtotal', 'holdingCount', 'archivedGroups']) {
      expect(body, `holdings data leaked "${leak}" to an anonymous caller`).not.toContain(leak)
    }
  })
})

test.describe('the dev session', () => {
  test.use({ storageState: NO_SESSION })

  test('signs in through /dev-login and back out through the shell', async ({ page }) => {
    await page.goto('/dev-login')
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Net worth' })).toBeVisible()

    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page).toHaveURL('/login')

    await page.goto('/holdings')
    await expect(page).toHaveURL('/login?next=%2Fholdings')
  })
})

test.describe('a member who has not confirmed the address', () => {
  test.use({ storageState: NO_SESSION })

  test('is told to confirm it, and only with the right password', async ({ page, playwright }) => {
    const owner = await ownerContext(playwright)
    const email = `e2e-unconfirmed-${Date.now()}@${TENANT_EMAIL_DOMAIN}`
    const id = await createDoc(owner, 'users', {
      email,
      password: TENANT_PASSWORD,
      role: 'member',
      status: 'active',
      _verified: false,
    })
    try {
      const signIn = async (password: string): Promise<void> => {
        await page.goto('/login')
        await page.getByLabel('Email').fill(email)
        await page.getByLabel('Password', { exact: true }).fill(password)
        await page.getByRole('button', { name: 'Sign in', exact: true }).click()
      }
      await signIn('not the password at all')
      await expect(page.getByText('Wrong email or password.')).toBeVisible()
      await signIn(TENANT_PASSWORD)
      await expect(page.getByText('Confirm your email address first.')).toBeVisible()

      const onPhone = await page.request.post('/api/mobile/auth/login', {
        data: { email, password: TENANT_PASSWORD },
      })
      expect(onPhone.status()).toBe(403)
      expect(await onPhone.json()).toMatchObject({ code: 'email-unconfirmed' })
    } finally {
      await deleteDoc(owner, 'users', id)
      await owner.dispose()
    }
  })
})
