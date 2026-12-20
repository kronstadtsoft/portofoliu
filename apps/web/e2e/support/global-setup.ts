import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { chromium, type FullConfig } from '@playwright/test'
import { cmsOrigin, mcpOrigin, pricesOrigin } from './dev-vars'
import { assertNonProductionOrigin, assertSafeE2eEnvironment } from './origin-guard'
import { E2E_PORT, SESSION_STATE_PATH, WEB_ROOT } from './paths'

export default async function globalSetup(config: FullConfig): Promise<void> {
  assertSafeE2eEnvironment(WEB_ROOT)
  cmsOrigin()
  mcpOrigin()
  pricesOrigin()

  const baseURL = assertNonProductionOrigin(
    config.projects[0]?.use.baseURL ?? `http://localhost:${E2E_PORT}`,
    'playwright.baseURL',
  )
  await mkdir(dirname(SESSION_STATE_PATH), { recursive: true })

  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ baseURL })
    const page = await context.newPage()
    const response = await page.goto('/dev-login')
    const status = response?.status() ?? 0

    if (new URL(page.url()).pathname !== '/') {
      const detail = await page.textContent('body')
      throw new Error(
        `/dev-login did not establish a session (${status}, landed on ${page.url()}). ` +
          `The CMS said: ${detail?.trim().slice(0, 200) ?? 'nothing'}`,
      )
    }
    await page.getByRole('heading', { level: 1, name: 'Net worth' }).waitFor()
    await context.storageState({ path: SESSION_STATE_PATH })
  } finally {
    await browser.close()
  }
}
