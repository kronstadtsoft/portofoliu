import type { BrowserContext } from '@playwright/test'
import { turnstileSiteKey } from './support/dev-vars'
import { expect, test } from './support/fixtures'

const NO_SESSION = { cookies: [], origins: [] }

const UNKNOWN_ADDRESS = 'nobody@e2e.invalid'

const SCREENS = [
  {
    path: '/signup',
    action: 'signup',
    fields: { Email: UNKNOWN_ADDRESS, Password: 'a'.repeat(16) },
    form: { email: UNKNOWN_ADDRESS, password: 'a'.repeat(16) },
    landing: 'sent=1',
    inert: false,
  },
  {
    path: '/forgot-password',
    action: 'forgot-password',
    fields: { Email: UNKNOWN_ADDRESS },
    form: { email: UNKNOWN_ADDRESS },
    landing: 'sent=1',
    inert: true,
  },
  {
    path: '/verify',
    action: 'resend-verification',
    fields: { Email: UNKNOWN_ADDRESS },
    form: { email: UNKNOWN_ADDRESS },
    landing: 'resent=1',
    inert: true,
  },
] as const

const FAIL_CLOSED_STATUSES = [403, 503]

const TOKEN_FIELD = 'cf-turnstile-response'

const cookieNames = async (context: BrowserContext): Promise<readonly string[]> =>
  (await context.cookies()).map((cookie) => `${cookie.domain} ${cookie.name}`)

const configured = (): boolean => turnstileSiteKey() !== ''

test.describe('the human check', () => {
  test.use({ storageState: NO_SESSION })

  for (const screen of SCREENS) {
    test(`${screen.path} solves the "${screen.action}" check with Cloudflare alone and no cookie`, async ({
      page,
      context,
    }) => {
      await page.goto(screen.path)

      if (!configured()) {
        await expect(page.getByText('This form is closed until its human check')).toBeVisible()
        expect(await cookieNames(context)).toEqual([])
        return
      }

      await expect(page.locator(`input[name="${TOKEN_FIELD}"]`)).toHaveCount(1)
      await expect(
        page.locator('script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'),
        'the widget script must come from Cloudflare and nowhere else',
      ).toHaveCount(1)
      const hosts = await page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            'script[src], iframe[src], img[src], link[href]',
          ),
        ]
          .map((node) => node.getAttribute('src') ?? node.getAttribute('href') ?? '')
          .map((value) => new URL(value, document.baseURI).host)
          .filter((host, index, all) => all.indexOf(host) === index),
      )
      expect(
        hosts.filter((host) => host !== new URL(page.url()).host),
        'a party other than Cloudflare appeared on an auth screen',
      ).toEqual(['challenges.cloudflare.com'])

      await expect(page.locator(`input[name="${TOKEN_FIELD}"]`)).not.toHaveValue('', {
        timeout: 20_000,
      })
      expect(
        await cookieNames(context),
        'the human check put a cookie in the browser; the privacy notice says there are two',
      ).toEqual([])
    })

    test(`${screen.path} refuses a submission carrying no token`, async ({ request }) => {
      const response = await request.post(screen.path, {
        form: screen.form,
        headers: { 'Sec-Fetch-Site': 'same-origin' },
        maxRedirects: 0,
      })

      expect(
        FAIL_CLOSED_STATUSES,
        `${screen.path} answered ${response.status()} to a tokenless post`,
      ).toContain(response.status())
      expect(response.headers()['location'] ?? '').not.toContain(screen.landing)
    })
  }

  for (const screen of SCREENS.filter((candidate) => candidate.inert)) {
    test(`${screen.path} accepts a submission that solved the challenge`, async ({ page }) => {
      test.fail(!configured(), 'no TURNSTILE_SITE_KEY in apps/web/.dev.vars')

      await page.goto(screen.path)
      await expect(page.locator(`input[name="${TOKEN_FIELD}"]`)).not.toHaveValue('', {
        timeout: 20_000,
      })
      for (const [label, value] of Object.entries(screen.fields)) {
        await page.getByLabel(label).fill(value)
      }
      await page.locator('form').getByRole('button').click()

      await expect(page).toHaveURL(new RegExp(`${screen.path}\\?${screen.landing}$`))
    })

    test(`${screen.path} holds a press made before the check finished, then sends it`, async ({
      page,
    }) => {
      test.fail(!configured(), 'no TURNSTILE_SITE_KEY in apps/web/.dev.vars')

      // The widget's script is held back until after the press, so the press is always early.
      // Its tag is added only once the page has hydrated, so waiting for it also keeps the press
      // from landing before the form is listening, which only the server could answer.
      let release = (): void => undefined
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      await page.route('**/turnstile/v0/api.js*', async (route) => {
        await held
        await route.continue()
      })
      await page.goto(screen.path)
      await page.locator('script[src*="/turnstile/v0/api.js"]').waitFor({ state: 'attached' })
      for (const [label, value] of Object.entries(screen.fields)) {
        await page.getByLabel(label).fill(value)
      }
      await page.locator('form').getByRole('button').first().click()
      release()

      await expect(page).toHaveURL(new RegExp(`${screen.path}\\?${screen.landing}$`), {
        timeout: 20_000,
      })
      await expect(page.getByText('The human check did not pass')).toHaveCount(0)
    })
  }

  test('/human-check hands the mobile app a token, with no cookie', async ({ page, context }) => {
    test.fail(!configured(), 'no TURNSTILE_SITE_KEY in apps/web/.dev.vars')

    const messages: string[] = []
    await page.exposeFunction('tellTest', (message: string) => messages.push(message))
    await page.addInitScript(() => {
      Object.assign(globalThis, {
        ReactNativeWebView: {
          postMessage: (message: string) => Reflect.get(globalThis, 'tellTest')(message),
        },
      })
    })
    await page.goto('/human-check?theme=dark')

    await expect.poll(() => messages.length, { timeout: 20_000 }).toBeGreaterThan(0)
    expect(JSON.parse(messages[0] ?? '')).toEqual({ token: expect.stringMatching(/./) })
    expect(await cookieNames(context)).toEqual([])
  })
})
