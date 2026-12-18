import { NextRequest } from 'next/server'
import { extractJWT, type Payload } from 'payload'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

// A test key pair and a stubbed key set: nothing here reaches the real Access endpoints.
const TEAM = 'https://team.cloudflareaccess.test'
const AUD = 'the-application-audience'
const vars: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string } = {
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: AUD,
}

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env: vars }) }))

const { middleware } = await import('../src/middleware')

const ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const
const KID = 'test-key'

let signing: CryptoKey
let forger: CryptoKey
let jwks: unknown
let certsDown = false
const certFetches: string[] = []

const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

const json = (value: unknown) => b64url(new TextEncoder().encode(JSON.stringify(value)))

const keyPair = () =>
  crypto.subtle.generateKey(
    { ...ALGORITHM, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['sign', 'verify'],
  )

beforeAll(async () => {
  const real = await keyPair()
  const fake = await keyPair()
  signing = real.privateKey
  forger = fake.privateKey
  jwks = { keys: [{ ...(await crypto.subtle.exportKey('jwk', real.publicKey)), kid: KID }] }
  vi.stubGlobal('fetch', (url: string) => {
    certFetches.push(url)
    return Promise.resolve(
      certsDown ? new Response('', { status: 502 }) : Response.json(jwks as object),
    )
  })
})

afterEach(() => {
  vars.ACCESS_TEAM_DOMAIN = TEAM
  vars.ACCESS_AUD = AUD
  certsDown = false
})

const now = () => Math.floor(Date.now() / 1000)

const accessToken = async (
  claims: Record<string, unknown> = {},
  key: CryptoKey = signing,
): Promise<string> => {
  const head = json({ alg: 'RS256', kid: KID, typ: 'JWT' })
  const body = json({ iss: TEAM, aud: [AUD], exp: now() + 3600, iat: now(), ...claims })
  const signature = await crypto.subtle.sign(
    ALGORITHM,
    key,
    new TextEncoder().encode(`${head}.${body}`),
  )
  return `${head}.${body}.${b64url(new Uint8Array(signature))}`
}

const PUBLIC = { 'CF-Connecting-IP': '203.0.113.7' }
const OWNER_COOKIE = 'payload-token=owner-session-jwt'

const at = (path: string, headers: Record<string, string>) =>
  middleware(new NextRequest(`https://cms.portofoliu.app${path}`, { headers }))

// What Payload receives: Next forwards overridden request headers through these markers.
const forwarded = (response: Response, name: string, sent: string | null): string | null => {
  const overridden = response.headers.get('x-middleware-override-headers')
  if (overridden === null) {
    return sent
  }
  return overridden.split(',').includes(name)
    ? response.headers.get(`x-middleware-request-${name}`)
    : null
}

const sessionReaches = async (path: string, headers: Record<string, string>) => {
  const response = await at(path, headers)
  const sent = new Headers(headers)
  const cookie = forwarded(response, 'cookie', sent.get('cookie'))
  const authorization = forwarded(response, 'authorization', sent.get('authorization'))
  return {
    cookie: cookie?.includes('payload-token=') === true,
    jwt: authorization?.startsWith('JWT ') === true,
    authorization,
    cookieHeader: cookie,
  }
}

const readByPayload = (cookie: string): string | null =>
  extractJWT({
    headers: new Headers({ Cookie: cookie }),
    payload: {
      config: { auth: { jwtOrder: ['cookie'] }, cookiePrefix: 'payload', csrf: [] },
    } as unknown as Payload,
  })

describe('an owner session on the public origin', () => {
  it.each(['/admin/collections/users', '/api/users/me', '/api/holdings'])(
    'is honoured at %s with a valid Access token in the cookie',
    async (path) => {
      const token = await accessToken()
      const reached = await sessionReaches(path, {
        ...PUBLIC,
        Cookie: `CF_Authorization=${token}; ${OWNER_COOKIE}`,
      })
      expect(reached.cookie).toBe(true)
    },
  )

  it('is honoured with the assertion header the edge adds', async () => {
    const reached = await sessionReaches('/api/users/login', {
      ...PUBLIC,
      'Cf-Access-Jwt-Assertion': await accessToken(),
      Authorization: 'JWT owner-session-jwt',
    })
    expect(reached.jwt).toBe(true)
  })

  it.each([
    ['no Access token', async () => ''],
    ['an expired token', () => accessToken({ exp: now() - 5 })],
    ['a token not valid yet', () => accessToken({ nbf: now() + 600 })],
    ['another application', () => accessToken({ aud: ['another-audience'] })],
    ['another team', () => accessToken({ iss: 'https://elsewhere.cloudflareaccess.test' })],
    ['a forged signature', () => accessToken({}, forger)],
    [
      'an unknown key id',
      async () => (await accessToken()).replace(/^[^.]+/, json({ alg: 'RS256', kid: 'other' })),
    ],
    [
      'an unsigned token',
      async () =>
        `${json({ alg: 'none', kid: KID })}.${json({ iss: TEAM, aud: AUD, exp: now() + 60 })}.`,
    ],
  ])('is signed out with %s', async (_name, make) => {
    const token = await make()
    const reached = await sessionReaches('/api/users/me', {
      ...PUBLIC,
      Cookie: `theme=dark; ${token === '' ? '' : `CF_Authorization=${token}; `}${OWNER_COOKIE}`,
      Authorization: 'JWT owner-session-jwt',
    })
    expect(reached).toEqual({ authorization: null, cookie: false, cookieHeader: null, jwt: false })
  })

  it.each(['payload-token =jwt', 'theme=dark;payload-token\t=jwt', ' payload-token = jwt'])(
    'is signed out without one when the cookie is spelled %j',
    async (cookie) => {
      const reached = await sessionReaches('/api/users/me', { ...PUBLIC, Cookie: cookie })
      expect(readByPayload(cookie)?.trim()).toBe('jwt')
      expect(reached.cookieHeader ?? '').not.toContain('payload-token')
    },
  )

  it('is honoured when the team domain is set without its scheme', async () => {
    vars.ACCESS_TEAM_DOMAIN = TEAM.replace('https://', '')
    const reached = await sessionReaches('/admin', {
      ...PUBLIC,
      Cookie: `CF_Authorization=${await accessToken()}; ${OWNER_COOKIE}`,
    })
    expect(reached.cookie).toBe(true)
  })

  it('says in the log why it was ignored', async () => {
    const logged = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await sessionReaches('/api/users/me', {
      ...PUBLIC,
      Cookie: `CF_Authorization=${await accessToken({ aud: ['elsewhere'] })}; ${OWNER_COOKIE}`,
    })
    expect(JSON.stringify(logged.mock.calls)).toContain('another audience')
    logged.mockRestore()
  })

  it('is signed out when the key set cannot be fetched', async () => {
    vars.ACCESS_TEAM_DOMAIN = 'https://down.cloudflareaccess.test'
    certsDown = true
    const token = await accessToken({ iss: 'https://down.cloudflareaccess.test' })
    const reached = await sessionReaches('/api/users/me', {
      ...PUBLIC,
      Cookie: `CF_Authorization=${token}; ${OWNER_COOKIE}`,
    })
    expect(reached.cookie).toBe(false)
  })
})

describe('a key set that cannot be fetched', () => {
  const FLAKY = 'https://flaky.cloudflareaccess.test'

  afterEach(() => {
    vi.useRealTimers()
  })

  it('is not asked for again on every request, and signs nobody in meanwhile', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vars.ACCESS_TEAM_DOMAIN = FLAKY
    const token = await accessToken({ iss: FLAKY })
    const ask = () =>
      sessionReaches('/api/users/me', {
        ...PUBLIC,
        Cookie: `CF_Authorization=${token}; ${OWNER_COOKIE}`,
      })
    const fetches = () => certFetches.filter((url) => new URL(url).origin === FLAKY).length

    certsDown = true
    expect((await ask()).cookie).toBe(false)
    certsDown = false
    expect((await ask()).cookie).toBe(false)
    expect(fetches()).toBe(1)

    vi.advanceTimersByTime(31_000)
    expect((await ask()).cookie).toBe(true)
    expect(fetches()).toBe(2)
  })
})

describe('what the Access check leaves alone', () => {
  it('a service-binding call from web, mcp or prices, which carries no CF-Connecting-IP', async () => {
    const reached = await sessionReaches('/api/users/me', { Cookie: OWNER_COOKIE })
    expect(reached.cookie).toBe(true)
  })

  it.each([
    ['the agent key', 'users API-Key the-agent-key'],
    ['a personal key', `Bearer pat_${'a'.repeat(43)}`],
  ])('%s', async (_name, authorization) => {
    const response = await at('/api/holdings', { ...PUBLIC, Authorization: authorization })
    expect(forwarded(response, 'authorization', authorization)).toBe(authorization)
  })

  it('a personal key sent beside a stray session cookie', async () => {
    const authorization = `Bearer pat_${'b'.repeat(43)}`
    const reached = await sessionReaches('/api/holdings', {
      ...PUBLIC,
      Cookie: OWNER_COOKIE,
      Authorization: authorization,
    })
    expect(reached).toMatchObject({ cookie: false, authorization })
  })

  it('/version', async () => {
    const reached = await sessionReaches('/version', { ...PUBLIC, Cookie: OWNER_COOKIE })
    expect(reached.cookie).toBe(true)
  })

  it('everything, when the variables are unset', async () => {
    delete vars.ACCESS_TEAM_DOMAIN
    delete vars.ACCESS_AUD
    const reached = await sessionReaches('/admin', { ...PUBLIC, Cookie: OWNER_COOKIE })
    expect(reached.cookie).toBe(true)
  })

  it('a request with no session, without fetching keys', async () => {
    certFetches.length = 0
    await at('/api/prices', { ...PUBLIC })
    expect(certFetches).toEqual([])
  })
})
