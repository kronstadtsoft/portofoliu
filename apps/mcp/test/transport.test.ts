import { MCP_ORIGIN, STRICT_TRANSPORT } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import worker from '../src/index'
import { executionContext, fakeLimiter } from './fakes/bindings'
import { fakeCms, page } from './fakes/cms'
import { consentEnv } from './fakes/consent'

const ask = (env: Env, path: string): Promise<Response> =>
  worker.fetch(
    new Request(`${MCP_ORIGIN}${path}`, { headers: { 'CF-Connecting-IP': '203.0.113.9' } }),
    env,
    executionContext(),
  )

describe('HSTS on the MCP worker', () => {
  it('is sent with what the OAuth provider answers', async () => {
    const { env } = consentEnv({ cms: fakeCms(() => page([])) })
    const response = await ask(env, '/.well-known/oauth-authorization-server')

    expect(response.status).toBe(200)
    expect(response.headers.get('Strict-Transport-Security')).toBe(STRICT_TRANSPORT)
  })

  it('is sent with a refusal the worker answers itself', async () => {
    const { env } = consentEnv({ cms: fakeCms(() => page([])) })
    const limited = {
      ...env,
      PUBLIC_AUTHORIZE_LIMITER: fakeLimiter(false).limiter,
    } as unknown as Env
    const response = await ask(limited, '/authorize')

    expect(response.status).toBe(429)
    expect(response.headers.get('Strict-Transport-Security')).toBe(STRICT_TRANSPORT)
  })
})
