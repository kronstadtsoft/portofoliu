import { APP_SURFACE_HEADER, FRONT_DOOR_HEADER, MEMBER_SURFACE } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { cmsFetch, postJson } from '../app/lib/cms.server'

interface Sent {
  readonly url: string
  readonly headers: Headers
}

function record(): { readonly env: Env; readonly seen: () => Sent } {
  let sent: Sent = { url: '', headers: new Headers() }
  const env = {
    SIGNUP_SECRET: 'front-door-secret',
    CMS: {
      fetch: (url: string, init?: RequestInit) => {
        sent = { url, headers: new Headers(init?.headers) }
        return Promise.resolve(new Response('{}'))
      },
    },
  } as unknown as Env
  return { env, seen: () => sent }
}

describe('every request the web app sends to the cms', () => {
  it('declares the member surface, so the cms scopes it to the signed-in account', async () => {
    const { env, seen } = record()

    await cmsFetch(env, '/api/research?limit=10')

    expect(seen().headers.get(APP_SURFACE_HEADER)).toBe(MEMBER_SURFACE)
  })

  it('declares it on writes as well as reads', async () => {
    const { env, seen } = record()

    await postJson(env, '/api/tags', { name: 'Compounders' })

    expect(seen().headers.get(APP_SURFACE_HEADER)).toBe(MEMBER_SURFACE)
  })

  it('still carries the front door secret, which unlocks signup and recovery', async () => {
    const { env, seen } = record()

    await cmsFetch(env, '/api/users/login')

    expect(seen().headers.get(FRONT_DOOR_HEADER)).toBe('front-door-secret')
  })

  it('cannot have the surface overridden by a caller-supplied header', async () => {
    const { env, seen } = record()

    await cmsFetch(env, '/api/research', { headers: { [APP_SURFACE_HEADER]: 'operator' } })

    expect(seen().headers.get(APP_SURFACE_HEADER)).toBe(MEMBER_SURFACE)
  })
})
