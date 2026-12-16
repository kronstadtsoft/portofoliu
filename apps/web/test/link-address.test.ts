import { describe, expect, it } from 'vitest'
import { linkAddress } from '../app/lib/cms-auth.server'

interface Sent {
  path: string
  body: unknown
  secret: string | null
}

function cmsAnswering(answer: () => Promise<Response>): { env: Env; sent: Sent[] } {
  const sent: Sent[] = []
  const env = {
    SIGNUP_SECRET: 'front-door-secret',
    CMS: {
      fetch: (url: string, init: RequestInit) => {
        sent.push({
          path: new URL(url).pathname,
          body: JSON.parse(String(init.body)),
          secret: new Headers(init.headers).get('x-signup-secret'),
        })
        return answer()
      },
    },
  } as unknown as Env
  return { env, sent }
}

const json = (status: number, body: unknown) => () =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

const refusal = (status: number, code: string) =>
  json(status, { errors: [{ message: 'refused', data: { code } }] })

describe('reading the address a link belongs to', () => {
  it('asks the CMS through the front door with the purpose and the token', async () => {
    const { env, sent } = cmsAnswering(json(200, { email: 'ana@e2e.invalid' }))

    await linkAddress(env, 'reset', 'token-7')

    expect(sent).toEqual([
      {
        path: '/api/users/link-address',
        body: { purpose: 'reset', token: 'token-7' },
        secret: 'front-door-secret',
      },
    ])
  })

  it('answers the address of a live link', async () => {
    const { env } = cmsAnswering(json(200, { email: 'ana@e2e.invalid' }))

    expect(await linkAddress(env, 'signup', 'token-4')).toEqual({
      email: 'ana@e2e.invalid',
      link: null,
    })
  })

  it('names an expired link', async () => {
    const { env } = cmsAnswering(refusal(410, 'link-expired'))

    expect(await linkAddress(env, 'signup', 'token-4')).toEqual({ email: null, link: 'expired' })
  })

  it('names an invalid link', async () => {
    const { env } = cmsAnswering(refusal(400, 'link-invalid'))

    expect(await linkAddress(env, 'reset', 'token-4')).toEqual({ email: null, link: 'invalid' })
  })

  it('knows nothing when the CMS fails, so the page keeps its form', async () => {
    const { env } = cmsAnswering(json(502, { errors: [{ message: 'upstream' }] }))

    expect(await linkAddress(env, 'signup', 'token-4')).toEqual({ email: null, link: null })
  })

  it('knows nothing when the CMS cannot be reached', async () => {
    const { env } = cmsAnswering(() => Promise.reject(new Error('binding down')))

    expect(await linkAddress(env, 'signup', 'token-4')).toEqual({ email: null, link: null })
  })

  it('knows nothing when a success carries no JSON', async () => {
    const { env } = cmsAnswering(() =>
      Promise.resolve(new Response('<html>gateway</html>', { status: 200 })),
    )

    expect(await linkAddress(env, 'signup', 'token-4')).toEqual({ email: null, link: null })
  })
})
