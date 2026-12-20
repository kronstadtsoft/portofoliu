import { readFileSync } from 'node:fs'
import type { APIRequestContext, PlaywrightWorkerArgs } from '@playwright/test'
import { cmsOrigin } from './dev-vars'
import { assertNonProductionOrigin, assertSafeProcessEnv } from './origin-guard'
import { SESSION_STATE_PATH } from './paths'

const SESSION_COOKIE = '__Host-payload-token'

const CMS_COOKIE = 'payload-token'

export type Playwright = PlaywrightWorkerArgs['playwright']

// `next dev` closes a socket after 5 s idle, and a request sent on it as it closes fails with
// ECONNRESET. A busy runner widens that window, so no CMS context reuses a socket.
export function cmsRequest(
  playwright: Playwright,
  headers: Record<string, string>,
): Promise<APIRequestContext> {
  assertSafeProcessEnv()
  const baseURL = assertNonProductionOrigin(cmsOrigin(), 'CMS_DEV_URL')
  return playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { ...headers, Connection: 'close' },
  })
}

export function cmsContext(playwright: Playwright, token: string): Promise<APIRequestContext> {
  return cmsRequest(playwright, { Cookie: `${CMS_COOKIE}=${token}`, Origin: cmsOrigin() })
}

interface StoredState {
  readonly cookies?: readonly { readonly name: string; readonly value: string }[]
}

export function sessionToken(): string {
  const state = JSON.parse(readFileSync(SESSION_STATE_PATH, 'utf8')) as StoredState
  const token = state.cookies?.find((cookie) => cookie.name === SESSION_COOKIE)?.value ?? ''
  if (token === '') {
    throw new Error(`No ${SESSION_COOKIE} in ${SESSION_STATE_PATH} — the global setup did not run.`)
  }
  return token
}

export { expect, test } from '@playwright/test'
