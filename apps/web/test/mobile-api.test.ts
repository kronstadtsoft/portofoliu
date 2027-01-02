import {
  ACCOUNT_SUSPENDED_CODE,
  APP_SURFACE_HEADER,
  CAN_ADD,
  CURRENT_UPDATED_AT,
  EXPECTED_UPDATED_AT_HEADER,
  FIND_SYMBOLS,
  FRONT_DOOR_HEADER,
  type HistoryReview,
  type HoldingsAnswers,
  type HoldingsReview,
  historyAnswersOf,
  historyFields,
  holdingsAnswersOf,
  holdingsFields,
  MARKET_LATEST_PATH,
  MEMBER_SURFACE,
  POLICY_TITLE,
  sha256Hex,
  TWO_STEP_EXPIRED_CODE,
  TWO_STEP_REQUIRED_CODE,
  TWO_STEP_TOO_MANY_CODE,
  TWO_STEP_WRONG_CODE,
} from '@portfolio/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inLanguageOf } from '../app/i18n/language.server'
import { WRITTEN } from '../app/i18n/ro/written'
import { handleMobileApi } from '../app/lib/mobile-api.server'
import { pkceChallengeOf, sealMobileAuthCode } from '../app/lib/mobile-auth.server'
import { clearJwksCache } from '../app/lib/social-auth.server'
import { oidcSigner } from './oidc'

const SIGNUP_SECRET = 'test-signup-secret-32-bytes-minimum'
const EXP = 1_900_000_000
const NOW = new Date('2026-12-15T12:00:00.000Z')
const ACTIVE_USER = {
  id: 7,
  email: 'member@example.invalid',
  name: 'Alex',
  role: 'owner',
  status: 'active',
  _verified: true,
  plan: 'free',
}
const MARKET = { prices: [], fxRates: [] }

interface CmsCall {
  readonly method: string
  readonly path: string
  readonly search: Record<string, string>
  readonly headers: Headers
  readonly body: unknown
}

// What the CMS answers, by "METHOD /path". Anything a test did not name is a 404, so a route that
// asks for the wrong thing cannot pass.
let answers: Record<string, () => Response>
let calls: CmsCall[]
const loginLimit = vi.fn()
const addressLimit = vi.fn()
const exportLimit = vi.fn()
const refreshLimit = vi.fn()

const page = (docs: readonly unknown[]) => () =>
  Response.json({ docs, totalDocs: docs.length, hasNextPage: false })

const cms = (url: string, init?: RequestInit): Promise<Response> => {
  const { origin, pathname, searchParams } = new URL(url)
  const method = init?.method ?? 'GET'
  const { body } = init ?? {}
  calls.push({
    method,
    path: pathname,
    search: Object.fromEntries(searchParams),
    headers: new Headers(init?.headers),
    body: typeof body === 'string' ? JSON.parse(body) : body,
  })
  const answer = origin === 'https://cms.portofoliu.app' && answers[`${method} ${pathname}`]
  return Promise.resolve(answer ? answer() : new Response('no such answer', { status: 404 }))
}

const env = (overrides: Record<string, unknown> = {}): Env =>
  ({
    SIGNUP_SECRET,
    CMS: { fetch: cms },
    LOGIN_LIMITER: { limit: loginLimit },
    LOGIN_ACCOUNT_LIMITER: { limit: addressLimit },
    EXPORT_LIMITER: { limit: exportLimit },
    REFRESH_LIMITER: { limit: refreshLimit },
    ...overrides,
  }) as unknown as Env

const background: Promise<unknown>[] = []

const execution = {
  waitUntil: (work: Promise<unknown>) => background.push(work),
} as unknown as ExecutionContext

const send = (splat: string, init: RequestInit = {}, configured = env()): Promise<Response> =>
  handleMobileApi(
    configured,
    new Request(`https://portofoliu.app/api/mobile/${splat}`, init),
    splat.split('?')[0] ?? '',
    execution,
  )

const post = (splat: string, body: unknown, configured = env()): Promise<Response> =>
  send(splat, { method: 'POST', body: JSON.stringify(body) }, configured)

const asMember = (
  method: string,
  splat: string,
  body?: unknown,
  headers: Record<string, string> = {},
  configured = env(),
): Promise<Response> =>
  send(
    splat,
    {
      method,
      headers: { Authorization: 'Bearer tok', ...headers },
      ...(body === undefined
        ? {}
        : { body: body instanceof FormData ? body : JSON.stringify(body) }),
    },
    configured,
  )

/** Everything sent to the CMS after the session was read, in order. */
const sent = () =>
  calls
    .filter(({ path }) => path !== '/api/users/me')
    .map(({ method, path, body }) => ({ method, path, body }))

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  vi.resetAllMocks()
  for (const limit of [loginLimit, addressLimit, exportLimit, refreshLimit]) {
    limit.mockResolvedValue({ success: true })
  }
  calls = []
  background.length = 0
  answers = {
    'GET /api/users/me': () => Response.json({ user: ACTIVE_USER }),
    'GET /api/user-settings/mine': () =>
      Response.json({ id: 31, baseCurrency: 'EUR', timeZone: 'UTC' }),
  }
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('signing in on the phone', () => {
  const credentials = { email: 'member@example.invalid', password: 'correct-horse-battery' }

  it('sends the credentials to the CMS sign-in through the front door', async () => {
    answers['POST /api/users/login'] = () =>
      Response.json({ token: 'session-jwt', exp: EXP, user: ACTIVE_USER })

    const response = await post('auth/login', { ...credentials, email: ' member@example.invalid ' })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      token: 'session-jwt',
      exp: EXP,
      user: { id: 7, email: 'member@example.invalid' },
    })
    expect(sent()).toEqual([{ method: 'POST', path: '/api/users/login', body: credentials }])
    expect(calls[0]?.headers.get(APP_SURFACE_HEADER)).toBe(MEMBER_SURFACE)
    expect(calls[0]?.headers.get(FRONT_DOOR_HEADER)).toBe(SIGNUP_SECRET)
  })

  it('answers 401 when the CMS refuses the credentials', async () => {
    answers['POST /api/users/login'] = () => new Response('{}', { status: 401 })

    expect((await post('auth/login', credentials)).status).toBe(401)
  })

  describe('of a member with two-step sign-in', () => {
    const refusedWith = (status: number, data: Record<string, unknown>) => () =>
      Response.json({ errors: [{ message: 'Why.', data }] }, { status })

    it('hands the app the challenge, and no session', async () => {
      answers['POST /api/users/login'] = refusedWith(401, {
        code: TWO_STEP_REQUIRED_CODE,
        challenge: 'sealed',
      })

      const response = await post('auth/login', credentials)

      expect(response.status).toBe(401)
      const body = (await response.json()) as Record<string, unknown>
      expect(body).toMatchObject({ code: TWO_STEP_REQUIRED_CODE, challenge: 'sealed' })
      expect(body['token']).toBeUndefined()
      expect(body['error']).toContain('Continue in browser')
    })

    it('ends the sign-in with the challenge and a code', async () => {
      answers['POST /api/users/two-step-login'] = () =>
        Response.json({ token: 'session-jwt', exp: EXP, user: ACTIVE_USER })

      const response = await post('auth/two-step', { challenge: 'sealed', code: '123456' })

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ token: 'session-jwt', user: { id: 7 } })
      expect(sent()).toEqual([
        {
          method: 'POST',
          path: '/api/users/two-step-login',
          body: { challenge: 'sealed', code: '123456' },
        },
      ])
    })

    it.each([
      [401, TWO_STEP_WRONG_CODE, 401],
      [429, TWO_STEP_TOO_MANY_CODE, 429],
      [401, TWO_STEP_EXPIRED_CODE, 401],
      [403, ACCOUNT_SUSPENDED_CODE, 403],
      [500, 'something-else', 502],
    ])('tells a %i with %s apart', async (status, code, told) => {
      answers['POST /api/users/two-step-login'] = refusedWith(status, { code })

      const response = await post('auth/two-step', { challenge: 'sealed', code: '123456' })

      expect(response.status).toBe(told)
      expect(await response.json()).toMatchObject({
        code: code === 'something-else' ? 'unavailable' : code,
      })
    })

    it('asks the CMS nothing without a code', async () => {
      expect((await post('auth/two-step', { challenge: 'sealed', code: ' ' })).status).toBe(400)
      expect(sent()).toEqual([])
    })
  })

  describe('once the address has been tried too often', () => {
    const guarded = env({ TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET: 'turnstile-secret' })
    const verdict = (result: Record<string, unknown>) => {
      const siteverify = vi.fn((_url: string, _init: RequestInit) =>
        Promise.resolve(Response.json(result)),
      )
      vi.stubGlobal('fetch', siteverify)
      return siteverify
    }

    beforeEach(() => {
      addressLimit.mockResolvedValue({ success: false })
      answers['POST /api/users/login'] = () =>
        Response.json({ token: 'session-jwt', exp: EXP, user: ACTIVE_USER })
    })

    it('signs in with a passed human check, and keeps its token from the CMS', async () => {
      const siteverify = verdict({
        success: true,
        action: 'login',
        hostname: 'portofoliu.app',
      })

      const response = await post('auth/login', { ...credentials, humanCheck: 'one-time' }, guarded)

      expect(response.status).toBe(200)
      expect(String(siteverify.mock.calls[0]?.[1].body)).toContain('response=one-time')
      expect(sent()).toEqual([{ method: 'POST', path: '/api/users/login', body: credentials }])
    })

    it.each([
      ['Cloudflare refuses it', { success: false }],
      [
        'it was made for another form',
        { success: true, action: 'signup', hostname: 'portofoliu.app' },
      ],
      [
        'it was made on another site',
        { success: true, action: 'login', hostname: 'example.invalid' },
      ],
    ])('never tries the password when %s', async (_why, result) => {
      verdict(result)

      const response = await post('auth/login', { ...credentials, humanCheck: 'one-time' }, guarded)

      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({ code: 'challenge-failed' })
      expect(calls).toEqual([])
    })

    it('asks for the check when the token is missing or is not text', async () => {
      const siteverify = verdict({ success: true })

      for (const humanCheck of [undefined, '', 7, { token: 'x' }]) {
        const response = await post('auth/login', { ...credentials, humanCheck }, guarded)
        expect(response.status).toBe(429)
        expect(await response.json()).toMatchObject({ code: 'challenge-required' })
      }
      expect(siteverify).not.toHaveBeenCalled()
      expect(calls).toEqual([])
    })

    it('stays shut when the check is not configured', async () => {
      const response = await post('auth/login', { ...credentials, humanCheck: 'one-time' })

      expect(response.status).toBe(503)
      expect(calls).toEqual([])
    })

    it('still counts a passed check against the limit of the connection', async () => {
      loginLimit.mockResolvedValue({ success: false })
      const siteverify = verdict({ success: true })

      const response = await post('auth/login', { ...credentials, humanCheck: 'one-time' }, guarded)

      expect(response.status).toBe(429)
      expect(siteverify).not.toHaveBeenCalled()
    })
  })

  it('exchanges a PKCE-verified code for a session token', async () => {
    const verifier = 'verifier-0123456789-abcdefghijklmnopqrstuvwxyz-ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    const code = await sealMobileAuthCode(
      SIGNUP_SECRET,
      { token: 'pkce-jwt', exp: EXP, challenge: await pkceChallengeOf(verifier), userId: 7 },
      new Date(),
    )

    const response = await post('auth/exchange', { code, codeVerifier: verifier })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ token: 'pkce-jwt', user: { id: 7 } })
    expect(calls[0]?.headers.get('Cookie')).toBe('payload-token=pkce-jwt')
  })

  it('names the providers this server is set up for', async () => {
    const google = env({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' })

    expect(await (await send('auth/providers', {}, google)).json()).toEqual({
      google: true,
      appleWeb: false,
      appleNative: false,
    })
  })

  describe('with Apple', () => {
    const BUNDLE = 'app.portofoliu.test'
    const apple = env({ APPLE_IOS_BUNDLE_ID: BUNDLE })

    const identityToken = async (rawNonce: string): Promise<string> => {
      const signer = await oidcSigner()
      clearJwksCache()
      vi.stubGlobal('fetch', () => Promise.resolve(Response.json(signer.jwks)))
      const seconds = Math.floor(NOW.getTime() / 1000)
      return signer.sign({
        iss: 'https://appleid.apple.com',
        aud: BUNDLE,
        sub: 'apple-subject',
        email: 'member@example.invalid',
        email_verified: 'true',
        nonce: await sha256Hex(rawNonce),
        iat: seconds,
        exp: seconds + 600,
      })
    }

    it('signs in the member a verified identity token names', async () => {
      answers['POST /api/users/oauth-login'] = () =>
        Response.json({ token: 'apple-jwt', exp: EXP, user: ACTIVE_USER })

      const response = await post(
        'auth/apple',
        { identityToken: await identityToken('raw'), rawNonce: 'raw', fullName: 'Alex' },
        apple,
      )

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ token: 'apple-jwt', exp: EXP })
      expect(sent()).toMatchObject([
        {
          method: 'POST',
          path: '/api/users/oauth-login',
          body: { provider: 'apple', subject: 'apple-subject', email: 'member@example.invalid' },
        },
      ])
    })

    it('asks the CMS nothing for a token made for another sign-in', async () => {
      const response = await post(
        'auth/apple',
        { identityToken: await identityToken('raw'), rawNonce: 'other' },
        apple,
      )

      expect(response.status).toBe(401)
      expect(calls).toEqual([])
    })
  })
})

describe('the phone session', () => {
  it('never comes from a cookie', async () => {
    const response = await send('auth/me', {
      headers: { Cookie: '__Host-payload-token=browser-cookie' },
    })

    expect(response.status).toBe(401)
    expect(calls).toEqual([])
  })

  it('is refused to a suspended member', async () => {
    answers['GET /api/users/me'] = () =>
      Response.json({ user: { ...ACTIVE_USER, status: 'suspended' } })

    const response = await asMember('GET', 'auth/me')

    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ code: ACCOUNT_SUSPENDED_CODE })
  })

  it('is renewed with the token the CMS gives back', async () => {
    answers['POST /api/users/refresh-token'] = () =>
      Response.json({ refreshedToken: 'newer-jwt', exp: EXP, user: ACTIVE_USER })

    const response = await asMember('POST', 'auth/refresh')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ token: 'newer-jwt', exp: EXP, user: { id: 7 } })
    expect(calls.at(-1)?.headers.get('Cookie')).toBe('payload-token=tok')
  })

  it('ends when the CMS will not renew it', async () => {
    answers['POST /api/users/refresh-token'] = () => new Response('{}', { status: 403 })

    expect((await asMember('POST', 'auth/refresh')).status).toBe(401)
  })

  it('is revoked in the CMS on sign-out', async () => {
    answers['POST /api/users/logout'] = () => Response.json({})

    const response = await asMember('POST', 'auth/logout')

    expect(response.status).toBe(200)
    expect(sent()).toMatchObject([{ method: 'POST', path: '/api/users/logout' }])
    expect(calls.at(-1)?.headers.get('Cookie')).toBe('payload-token=tok')
  })

  it('forgets the phone that had alerts on, while the session still allows it', async () => {
    const response = await asMember('POST', 'auth/logout', { pushToken: 'phone' })

    expect(response.status).toBe(200)
    expect(sent()).toMatchObject([
      { method: 'POST', path: '/api/push-devices/forget', body: { token: 'phone' } },
      { method: 'POST', path: '/api/users/logout' },
    ])
  })
})

describe('price alerts on the phone', () => {
  const phone = { platform: 'ios', token: 'a'.repeat(64), locale: 'ro' }

  it('hands the phone to the CMS, and takes it back', async () => {
    answers['POST /api/push-devices/register'] = () => Response.json({ ok: true })
    answers['POST /api/push-devices/forget'] = () => Response.json({ ok: true })

    const kept = await asMember('POST', 'push-device', { ...phone, owner: 1 })
    const forgotten = await asMember('POST', 'push-device/forget', { token: phone.token })
    expect([kept.ok, forgotten.ok]).toEqual([true, true])
    expect(sent()).toEqual([
      { method: 'POST', path: '/api/push-devices/register', body: phone },
      { method: 'POST', path: '/api/push-devices/forget', body: { token: phone.token } },
    ])
  })

  it('refuses a phone it cannot read', async () => {
    const response = await asMember('POST', 'push-device', { ...phone, token: 'short' })
    expect(response.status).toBe(400)
    expect(sent()).toEqual([])
  })
})

describe('writes from the phone', () => {
  it.each(['holdings', 'accounts', 'research', 'events', 'alerts'])(
    'reach the same record of %s',
    async (slug) => {
      answers[`POST /api/${slug}`] = () => Response.json({ doc: { id: 12 } }, { status: 201 })
      answers[`PATCH /api/${slug}/12`] = () => Response.json({ doc: { id: 12 } })
      answers[`DELETE /api/${slug}/12`] = () => Response.json({ doc: { id: 12 } })

      expect((await asMember('POST', slug, { name: 'New' })).status).toBe(201)
      expect((await asMember('PATCH', `${slug}/12`, { name: 'Newer' })).status).toBe(200)
      expect((await asMember('DELETE', `${slug}/12`)).status).toBe(200)

      expect(sent()).toEqual([
        { method: 'POST', path: `/api/${slug}`, body: { name: 'New' } },
        { method: 'PATCH', path: `/api/${slug}/12`, body: { name: 'Newer' } },
        { method: 'DELETE', path: `/api/${slug}/12`, body: undefined },
      ])
    },
  )

  it('keep a currency that the first app does not know', async () => {
    const stored = {
      id: 12,
      manualValue: { amount: 10_000, currency: 'TRY' },
      costBasis: { amount: 9, currency: 'EUR' },
    }
    answers['GET /api/holdings/12'] = () => Response.json(stored)
    answers['PATCH /api/holdings/12'] = () => Response.json({ doc: { id: 12 } })
    const edit = (client: string, body: unknown) =>
      send('holdings/12', {
        method: 'PATCH',
        body: JSON.stringify(body),
        headers: { Authorization: 'Bearer phone-token', 'X-Portofoliu-Client': client },
      })
    const inEuro = { manualValue: { amount: 12_000, currency: 'EUR' } }

    const refused = await edit('mobile/0.1.0 ios', inEuro)
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({ code: 'app-too-old' })
    const cost = { costBasis: { amount: 8, currency: 'EUR' } }
    expect((await edit('mobile/0.1.0 ios', cost)).status).toBe(200)
    expect((await edit('mobile/0.2.0 ios', inEuro)).status).toBe(200)
  })

  it('make one record of a create sent twice, with the fields as last sent', async () => {
    const requestId = '4b1c0f9e-7f6a-4a34-9f0e-3a4c5d6e7f80'
    let made: { id: number }[] = []
    answers['GET /api/holdings'] = () => Response.json({ docs: made })
    answers['POST /api/holdings'] = () => {
      made = [{ id: 12 }]
      return Response.json({ doc: { id: 12 } }, { status: 201 })
    }
    answers['PATCH /api/holdings/12'] = () => Response.json({ doc: { id: 12 } })

    expect((await asMember('POST', 'holdings', { name: 'New', requestId })).status).toBe(201)
    expect((await asMember('POST', 'holdings', { name: 'Newer', requestId })).status).toBe(200)

    expect(sent().filter(({ method }) => method !== 'GET')).toEqual([
      { method: 'POST', path: '/api/holdings', body: { name: 'New', requestId } },
      { method: 'PATCH', path: '/api/holdings/12', body: { name: 'Newer' } },
    ])
  })

  it('find a transaction that a lost answer left behind, and never write over it', async () => {
    const entry = {
      holding: 4,
      type: 'buy',
      date: '2026-12-10T00:00:00.000Z',
      quantity: 1,
      amount: 80,
      currency: 'EUR',
      notes: null,
      changesHolding: false,
      requestId: '4b1c0f9e-7f6a-4a34-9f0e-3a4c5d6e7f80',
    }
    answers['POST /api/transactions'] = () =>
      Response.json({ errors: [{ message: 'Value must be unique' }] }, { status: 400 })
    answers['GET /api/transactions'] = page([{ ...entry, id: 12 }])

    const again = await asMember('POST', 'transactions', entry)
    expect(again.status).toBe(201)
    expect(await again.json()).toMatchObject({ doc: { id: 12 } })

    const other = await asMember('POST', 'transactions', { ...entry, amount: 90 })
    expect(other.status).toBe(400)
    expect(await other.json()).toMatchObject({ error: expect.stringContaining('already saved') })
    expect(sent().some(({ method }) => method === 'PATCH')).toBe(false)
  })

  it('save over the record when a second attempt loses the race to create it', async () => {
    let reads = 0
    answers['GET /api/events'] = () => {
      reads += 1
      return Response.json({ docs: reads === 1 ? [] : [{ id: 12 }] })
    }
    answers['POST /api/events'] = () =>
      Response.json({ errors: [{ message: 'Value must be unique' }] }, { status: 400 })
    answers['PATCH /api/events/12'] = () => Response.json({ doc: { id: 12 } })

    expect((await asMember('POST', 'events', { title: 'Q4', requestId: 'r1' })).status).toBe(200)
  })

  it('can delete an API key, and neither create nor change one', async () => {
    answers['DELETE /api/api-keys/12'] = () => Response.json({ doc: { id: 12 } })

    expect((await asMember('POST', 'api-keys', {})).status).toBe(405)
    expect((await asMember('PATCH', 'api-keys/12', {})).status).toBe(405)
    expect((await asMember('DELETE', 'api-keys/12')).status).toBe(200)
    expect(sent()).toEqual([{ method: 'DELETE', path: '/api/api-keys/12', body: undefined }])
  })

  it('carry the version they edited, and say which one is newer', async () => {
    answers['PATCH /api/holdings/12'] = () =>
      Response.json(
        {
          errors: [
            { message: 'Stale write', data: { [CURRENT_UPDATED_AT]: '2026-12-20T10:00:00.000Z' } },
          ],
        },
        { status: 409 },
      )

    const response = await asMember(
      'PATCH',
      'holdings/12',
      { name: 'VWCE' },
      { [EXPECTED_UPDATED_AT_HEADER]: '2026-12-19T10:00:00.000Z' },
    )

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      code: 'stale-write',
      currentUpdatedAt: '2026-12-20T10:00:00.000Z',
    })
    const { headers } = calls.at(-1) ?? {}
    expect(headers?.get(APP_SURFACE_HEADER)).toBe(MEMBER_SURFACE)
    expect(headers?.get(EXPECTED_UPDATED_AT_HEADER)).toBe('2026-12-19T10:00:00.000Z')
  })

  it('acknowledge an alert by stamping its event', async () => {
    answers['PATCH /api/alert-events/5'] = () => Response.json({ doc: { id: 5 } })

    expect((await asMember('POST', 'alerts/acknowledge', { id: 5 })).status).toBe(200)
    expect((await asMember('POST', 'alerts/acknowledge', { id: '../5' })).status).toBe(400)
    expect(sent()).toEqual([
      {
        method: 'PATCH',
        path: '/api/alert-events/5',
        body: { acknowledgedAt: NOW.toISOString() },
      },
    ])
  })

  it('acknowledge several alerts in one request, up to what one query may name', async () => {
    answers['PATCH /api/alert-events'] = () => Response.json({ docs: [], errors: [] })

    expect((await asMember('POST', 'alerts/acknowledge', { ids: [5, 6] })).status).toBe(200)
    for (const ids of [[], [5, '../6'], Array.from({ length: 51 }, (_, index) => index + 1)]) {
      expect((await asMember('POST', 'alerts/acknowledge', { ids })).status).toBe(400)
    }
    expect(sent()).toHaveLength(1)
    answers['PATCH /api/alert-events'] = () =>
      Response.json({ docs: [{}], errors: [{ message: 'Something went wrong.' }] }, { status: 400 })
    const partly = await asMember('POST', 'alerts/acknowledge', { ids: [5, 6] })
    expect(partly.status).toBe(400)
    expect(await partly.json()).toMatchObject({ code: 'alerts-left' })
    expect(sent()[0]).toMatchObject({ body: { acknowledgedAt: NOW.toISOString() } })
  })

  it("change the member's own settings row", async () => {
    answers['PATCH /api/user-settings/31'] = () => Response.json({ doc: { id: 31 } })

    expect((await asMember('PATCH', 'settings', { baseCurrency: 'RON' })).status).toBe(200)
    expect(sent().at(-1)).toEqual({
      method: 'PATCH',
      path: '/api/user-settings/31',
      body: { baseCurrency: 'RON' },
    })
  })

  it('refresh prices when a save brings a symbol or a currency without a price', async () => {
    const saved = () => Response.json({ doc: { id: 12 } })
    answers['POST /api/holdings'] = saved
    answers['PATCH /api/holdings/12'] = saved
    answers['PATCH /api/research/3'] = saved
    answers['PATCH /api/user-settings/31'] = saved
    const refreshes = async (method: string, path: string, body: unknown) => {
      background.length = 0
      expect((await asMember(method, path, body)).ok).toBe(true)
      return background.length
    }

    expect(await refreshes('POST', 'holdings', { valuation: 'price-feed', symbol: 'TLV.RO' })).toBe(
      1,
    )
    expect(await refreshes('PATCH', 'holdings/12', { symbol: 'VWCE.DE' })).toBe(1)
    expect(await refreshes('PATCH', 'holdings/12', { closedAt: null })).toBe(1)
    expect(await refreshes('PATCH', 'research/3', { quoteSymbol: 'AAPL' })).toBe(1)
    expect(await refreshes('PATCH', 'settings', { baseCurrency: 'RON' })).toBe(1)

    expect(await refreshes('PATCH', 'holdings/12', { quantity: 3 })).toBe(0)
    expect(await refreshes('PATCH', 'holdings/12', { valuation: 'manual', symbol: null })).toBe(0)
    expect(await refreshes('PATCH', 'settings', { baseCurrency: 'EUR' })).toBe(0)
    expect(refreshLimit).toHaveBeenCalledWith({ key: 'refresh-auto:7' })
  })

  it('leave prices alone when the save was refused', async () => {
    answers['POST /api/holdings'] = () => Response.json({ errors: [] }, { status: 400 })

    expect((await asMember('POST', 'holdings', { symbol: 'TLV.RO' })).status).toBe(400)
    expect(background).toEqual([])
  })
})

describe('a research note on the phone', () => {
  const EARLIER = [
    { id: 'a', date: '2026-10-01T00:00:00.000Z', note: 'Opened', priceAtUpdate: 600 },
    { id: 'b', date: '2026-11-01T00:00:00.000Z', note: 'Added', priceAtUpdate: null },
  ]

  it('keeps every earlier update when one is logged', async () => {
    answers['GET /api/research/3'] = () => Response.json({ id: 3, updates: EARLIER })
    answers['PATCH /api/research/3'] = () => Response.json({ doc: { id: 3 } })

    const response = await asMember('POST', 'research/3/updates', {
      note: ' Results ',
      date: '2026-12-01',
      priceAtUpdate: 710.5,
    })

    expect(response.status).toBe(200)
    expect(sent().at(-1)).toEqual({
      method: 'PATCH',
      path: '/api/research/3',
      body: {
        updates: [
          ...EARLIER,
          { date: '2026-12-01T00:00:00.000Z', note: 'Results', priceAtUpdate: 710.5 },
        ],
      },
    })
  })

  // Stands in for the CMS: a save from any version but the current one is refused.
  const contested = (changes: number) => {
    let version = 0
    let updates: readonly unknown[] = EARLIER
    answers['GET /api/research/3'] = () => {
      const read = Response.json({ id: 3, updates, updatedAt: `v${version}` })
      if (version < changes) {
        version += 1
        updates = [...updates, { id: `other-${version}`, note: 'From elsewhere' }]
      }
      return read
    }
    answers['PATCH /api/research/3'] = () =>
      calls.at(-1)?.headers.get(EXPECTED_UPDATED_AT_HEADER) === `v${version}`
        ? Response.json({ doc: { id: 3 } })
        : Response.json(
            { errors: [{ message: 'Stale', data: { [CURRENT_UPDATED_AT]: `v${version}` } }] },
            { status: 409 },
          )
  }

  it('keeps an entry added elsewhere while this one was being saved', async () => {
    contested(1)

    expect((await asMember('POST', 'research/3/updates', { note: 'Mine' })).status).toBe(200)
    expect(sent().at(-1)?.body).toMatchObject({
      updates: [...EARLIER, { note: 'From elsewhere' }, { note: 'Mine' }],
    })
  })

  it('says so when the note never stops changing', async () => {
    contested(9)

    const response = await asMember('POST', 'research/3/updates', { note: 'Mine' })

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'stale-write' })
    expect(sent().filter(({ method }) => method === 'PATCH')).toHaveLength(3)
  })

  it('writes nothing for an empty update, or for a note it cannot read', async () => {
    expect((await asMember('POST', 'research/3/updates', { note: ' ' })).status).toBe(400)
    expect((await asMember('POST', 'research/3/updates', { note: 'Hi' })).status).toBe(404)
    expect(sent().map(({ method }) => method)).toEqual(['GET'])
  })

  it('confirms the buy zone against the valuation the note carries now', async () => {
    const zone = { low: 500, high: 600, currency: 'EUR', rationaleNote: 'Margin of safety' }
    answers['GET /api/research/3'] = () =>
      Response.json({
        id: 3,
        buyZone: { ...zone, derivedFromValue: { value: 700, basis: 'point' } },
        intrinsicValue: { valuePerShare: 800, currency: 'EUR', method: 'dcf' },
      })
    answers['PATCH /api/research/3'] = () => Response.json({ doc: { id: 3 } })

    expect((await asMember('POST', 'research/3/confirm-zone')).status).toBe(200)
    expect(sent().at(-1)).toMatchObject({
      method: 'PATCH',
      path: '/api/research/3',
      body: { buyZone: { ...zone, derivedFromValue: { value: 800, basis: 'point' } } },
    })
  })

  it('answers 404 without logging an error when confirming the buy zone of a missing note', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const missing = await asMember('POST', 'research/99/confirm-zone')

      expect(missing.status).toBe(404)
      expect(await missing.json()).toEqual({
        code: 'not-found',
        error: 'Research note not found.',
      })
      expect(sent().map(({ method }) => method)).toEqual(['GET'])
      expect(errorLog).not.toHaveBeenCalled()
    } finally {
      errorLog.mockRestore()
    }
  })

  it('answers 400 when confirming the buy zone of a note with no buy zone', async () => {
    answers['GET /api/research/4'] = () => Response.json({ id: 4, buyZone: null })
    const noZone = await asMember('POST', 'research/4/confirm-zone')

    expect(noZone.status).toBe(400)
    expect(await noZone.json()).toEqual({
      error: 'There is no buy zone on this note to confirm.',
    })
  })

  it('takes a document for this note', async () => {
    answers['POST /api/artifacts'] = () => Response.json({ doc: { id: 9 } }, { status: 201 })
    const form = new FormData()
    form.append('type', 'annual-report')
    form.append('file', new File(['%PDF-1.4 sample'], 'asml-2026.pdf', { type: 'application/pdf' }))

    expect((await asMember('POST', 'research/3/artifacts', form)).status).toBe(201)

    expect(sent()).toMatchObject([{ method: 'POST', path: '/api/artifacts' }])
    const upload = sent()[0]?.body as FormData
    expect(JSON.parse(String(upload.get('_payload')))).toEqual({
      type: 'annual-report',
      research: 3,
    })
    expect(await (upload.get('file') as File).text()).toBe('%PDF-1.4 sample')
  })

  it('gives back the document the CMS stores, under the name it was uploaded with', async () => {
    answers['GET /api/artifacts/9'] = () =>
      Response.json({
        id: 9,
        filename: 'rand-9.pdf',
        originalFilename: 'asml-2026.pdf',
        mimeType: 'application/pdf',
      })
    answers['GET /api/artifacts/file/rand-9.pdf'] = () => new Response('%PDF-1.4 sample')

    const response = await asMember('GET', 'artifacts/9/file')

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/pdf')
    expect(response.headers.get('Content-Disposition')).toContain('filename="asml-2026.pdf"')
    expect(await response.text()).toBe('%PDF-1.4 sample')

    answers['GET /api/artifacts/file/rand-9.pdf'] = () => new Response('busy', { status: 503 })
    const busy = await asMember('GET', 'artifacts/9/file')
    expect(busy.status).toBe(502)
    expect(await busy.json()).toMatchObject({ code: 'unavailable' })
  })

  it('deletes the document that was asked for', async () => {
    answers['DELETE /api/artifacts/9'] = () => Response.json({ doc: { id: 9 } })

    expect((await asMember('DELETE', 'artifacts/9')).status).toBe(200)
    expect(sent()).toEqual([{ method: 'DELETE', path: '/api/artifacts/9', body: undefined }])
  })
})

describe('the methodology on the phone', () => {
  const DOC = {
    id: 5,
    title: 'Rules',
    status: 'current',
    body: null,
    updatedAt: '2026-12-01',
    owner: 7,
  }

  it('lists the documents, and gives one with the versions it had', async () => {
    answers['GET /api/policies'] = page([DOC])
    answers['GET /api/policies/5'] = () => Response.json(DOC)
    answers['GET /api/policies/versions'] = page([
      { id: 9, parent: 5, updatedAt: '2026-12-01', version: { ...DOC, title: 'Old' } },
    ])

    const list = await asMember('GET', 'methodology')
    expect(await list.json()).toMatchObject({ documents: [{ id: 5, title: 'Rules' }] })
    const one = await asMember('GET', 'methodology/5')
    expect(await one.json()).toMatchObject({
      document: { id: 5, status: 'current' },
      versions: [{ id: 9, title: 'Old', savedAt: '2026-12-01' }],
    })
    expect((await asMember('GET', 'methodology/6')).status).toBe(404)

    // The outline is stored in English for everyone, and read in the language of the phone.
    answers['GET /api/policies/5'] = () => Response.json({ ...DOC, title: POLICY_TITLE })
    const url = 'https://portofoliu.app/api/mobile/methodology/5?lang=ro'
    const romanian = await inLanguageOf(new Request(url), () =>
      asMember('GET', 'methodology/5?lang=ro'),
    )
    expect(await romanian.json()).toMatchObject({ document: { title: WRITTEN[POLICY_TITLE] } })
  })

  it('starts, saves and deletes a document, and refuses an edit of an older one', async () => {
    answers['POST /api/policies'] = () => Response.json({ doc: { id: 6 } }, { status: 201 })
    const started = await asMember('POST', 'methodology', { start: 'blank' })
    expect([started.status, await started.json()]).toEqual([201, { id: 6 }])

    answers['PATCH /api/policies/6'] = () =>
      Response.json({ errors: [{ message: 'changed', data: {} }] }, { status: 409 })
    const stale = await asMember('PATCH', 'methodology/6', { title: 'New' })
    expect([stale.status, await stale.json()]).toMatchObject([409, { code: 'stale-write' }])

    answers['DELETE /api/policies/6'] = () => Response.json({ id: 6 })
    expect((await asMember('DELETE', 'methodology/6')).status).toBe(200)
    expect((await asMember('PUT', 'methodology/6', {})).status).toBe(405)
  })
})

describe('what the phone reads', () => {
  const holding = {
    id: 4,
    name: 'Cash',
    kind: 'cash',
    valuation: 'manual',
    quantity: 1,
    account: 2,
    manualValue: { amount: 100, currency: 'EUR', asOf: NOW.toISOString() },
    closedAt: null,
  }
  const note = { id: 3, company: 'ASML', status: 'watchlist', tags: [], updates: [] }

  beforeEach(() => {
    Object.assign(answers, {
      'GET /api/holdings': page([holding]),
      'GET /api/accounts': page([{ id: 2, name: 'Broker' }]),
      'GET /api/research': page([note]),
      'GET /api/tags': page([{ id: 8, name: 'Chips' }]),
      'GET /api/snapshots': page([]),
      'GET /api/alerts': page([]),
      'GET /api/alert-events': page([]),
      'GET /api/checklist-templates': page([{ id: 6, name: 'Moat', items: [] }]),
      'GET /api/api-keys': page([{ id: 5, keyPrefix: 'pf_test', label: 'Desk' }]),
      'GET /api/api-key-usage': page([{ apiKey: 5, operations: 12 }]),
      [`GET ${MARKET_LATEST_PATH}`]: () => Response.json(MARKET),
    })
  })

  it('shows the net worth and each holding under its account', async () => {
    const response = await asMember('GET', 'dashboard')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      user: { id: 7 },
      baseCurrency: 'EUR',
      netWorth: 100,
      valuedCount: 1,
      holdings: [{ name: 'Cash', accountName: 'Broker' }],
    })
  })

  it('lists holdings, accounts and research notes', async () => {
    expect(await (await asMember('GET', 'holdings')).json()).toMatchObject({
      baseCurrency: 'EUR',
      holdings: [{ id: 4, name: 'Cash' }],
    })
    expect(await (await asMember('GET', 'accounts')).json()).toMatchObject({
      accounts: [{ id: 2, name: 'Broker' }],
    })
    const research = await asMember('GET', 'research')
    expect(research.status).toBe(200)
    expect(JSON.stringify(await research.json())).toContain('ASML')
  })

  it('lists every alert under what it watches', async () => {
    answers['GET /api/alerts'] = page([
      { id: 11, rule: 'crosses-below', threshold: 5, currency: 'EUR', active: true, holding: 4 },
      { id: 12, rule: 'enters-buy-zone', active: true, research: 3 },
    ])

    const response = await asMember('GET', 'alerts')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      inbox: { rows: [], more: 0 },
      watched: [
        { name: 'ASML', to: '/research/3#alerts', unwatched: 'no-symbol', rows: [{ id: 12 }] },
        { name: 'Cash', unwatched: 'no-feed', zoneStale: false, rows: [{ id: 11 }] },
      ],
      driftPoints: null,
    })
  })

  it('still lists holdings when the research notes cannot be read', async () => {
    answers['GET /api/research'] = () => new Response(null, { status: 500 })

    const response = await asMember('GET', 'holdings')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      shaped: { groups: [{ rows: [{ name: 'Cash', noteId: null }] }] },
    })
  })

  it('opens one research note with its templates and tags', async () => {
    answers['GET /api/research/3'] = () =>
      Response.json({ ...note, updatedAt: NOW.toISOString(), checklistTemplate: 6 })

    const response = await asMember('GET', 'research/3')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      updatedAt: NOW.toISOString(),
      checklistTemplateId: 6,
      templates: [{ id: 6, name: 'Moat' }],
      allTags: [{ id: 8, name: 'Chips' }],
      today: '2026-12-15',
    })
    expect((await asMember('GET', 'research/99')).status).toBe(404)
  })

  it('tells how the value of a company changed, and opens the note when that cannot be read', async () => {
    const valued = (id: number, day: string, valuePerShare: number, revisionReason: string) => ({
      id,
      parent: 3,
      updatedAt: `${day}T00:00:00.000Z`,
      version: {
        ...note,
        intrinsicValue: { valuePerShare, currency: 'EUR', asOf: `${day}T00:00:00.000Z` },
        revisionReason,
      },
    })
    answers['GET /api/research/3'] = () => Response.json(note)
    expect(await (await asMember('GET', 'research/3')).json()).not.toHaveProperty('timeline')

    answers['GET /api/research/versions'] = page([
      valued(2, '2026-11-01', 800, 'Orders grew'),
      valued(1, '2026-10-01', 700, 'First look'),
    ])
    expect(await (await asMember('GET', 'research/3')).json()).toMatchObject({
      timeline: { revisions: [{ value: 700 }, { value: 800, reason: 'Orders grew' }] },
    })
  })

  it('reads the alerts on a holding against its latest price', async () => {
    const row = { rule: 'crosses-below', active: true, cooldownHours: 24, currency: 'EUR' }
    answers['GET /api/holdings/4'] = () =>
      Response.json({ ...holding, name: 'ASML', valuation: 'price-feed', symbol: 'ASML.AS' })
    answers['GET /api/alerts'] = page([
      { ...row, id: 1, threshold: 650 },
      { ...row, id: 2, threshold: 750 },
      { ...row, id: 3, threshold: 650, currency: 'USD' },
    ])
    const at = NOW.toISOString()
    answers[`GET ${MARKET_LATEST_PATH}`] = () =>
      Response.json({
        prices: [{ symbol: 'ASML.AS', price: 700, currency: 'EUR', fetchedAt: at, checkedAt: at }],
      })

    const response = await asMember('GET', 'holdings/4/alerts')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      name: 'ASML',
      alerts: {
        unwatched: null,
        hasZone: false,
        currency: 'EUR',
        price: 700,
        rows: [
          { id: 1, threshold: 650, cooldownHours: 24, paused: false, obstacle: null },
          { id: 2, obstacle: { code: 'already-below' } },
          { id: 3, obstacle: { code: 'currency', written: 'USD', quote: 'EUR' } },
        ],
      },
    })
  })

  it('reads what a holding earned with its transactions, and hides one that is not theirs', async () => {
    answers['GET /api/transactions'] = page([
      {
        id: 9,
        holding: 4,
        type: 'buy',
        date: '2026-06-01T00:00:00.000Z',
        quantity: 1,
        amount: 80,
        currency: 'EUR',
        changesHolding: false,
      },
    ])

    answers['GET /api/market-history'] = page([
      { series: 'world', days: { '2026-06-01': 100, [NOW.toISOString().slice(0, 10)]: 150 } },
    ])

    const response = await asMember('GET', 'holdings/4/transactions')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      name: 'Cash',
      currency: 'EUR',
      byHand: true,
      count: 1,
      entries: [{ id: 9, day: '2026-06-01', amount: 80 }],
      read: { ok: true, performance: { invested: 80, unrealised: 20 } },
      indexes: [{ series: 'world', total: 40 }],
    })
    expect((await asMember('GET', 'holdings/99/transactions')).status).toBe(404)
  })

  it('lists the splits its units went through, and no other', async () => {
    const splitAt = '2026-08-10T14:30:00.000Z'
    answers['GET /api/holdings'] = page([
      { ...holding, splitRatios: { '2020-08-31T14:30:00.000Z': 4, [splitAt]: 10 } },
    ])
    const [first, second] = ['2026-06-01', '2026-09-01'].map((day, at) => ({
      id: at + 1,
      holding: 4,
      type: 'buy',
      date: `${day}T00:00:00.000Z`,
      quantity: 1,
      amount: 80,
      currency: 'EUR',
      changesHolding: false,
    }))
    const splitsWith = async (entries: unknown[]) => {
      answers['GET /api/transactions'] = page(entries)
      const body = (await (await asMember('GET', 'holdings/4/transactions')).json()) as {
        splits: unknown
      }
      return body.splits
    }

    expect(await splitsWith([second, first])).toEqual([{ at: splitAt, ratio: 10 }])
    expect(await splitsWith([second])).toEqual([])
    expect(await splitsWith([])).toEqual([])
    expect(await splitsWith([{ ...first, date: '2026-08-10T00:00:00.000Z' }])).toEqual([])

    answers['GET /api/holdings'] = page([
      { ...holding, closedAt: '2026-07-01T00:00:00.000Z', splitRatios: { [splitAt]: 10 } },
    ])
    expect(await splitsWith([first])).toEqual([])

    // Closed by hand after the split, once with no sale recorded and once long after it was sold.
    answers['GET /api/holdings'] = page([
      { ...holding, closedAt: '2026-10-01T00:00:00.000Z', splitRatios: { [splitAt]: 10 } },
    ])
    expect(await splitsWith([first])).toEqual([{ at: splitAt, ratio: 10 }])
    const sale = { ...first, id: 3, type: 'sell', date: '2026-07-01T00:00:00.000Z' }
    const dividend = { ...first, id: 4, type: 'dividend', date: '2026-08-20T00:00:00.000Z' }
    expect(await splitsWith([{ ...dividend, quantity: null }, sale, first])).toEqual([])
  })

  it('names why a trade was refused, so that the phone can say it in Romanian', async () => {
    const message = 'That is more units than the holding has.'
    answers['POST /api/transactions'] = () =>
      Response.json(
        {
          errors: [
            {
              name: 'ValidationError',
              message: 'The following field is invalid: quantity',
              data: { errors: [{ code: 'trade-too-many', path: 'quantity', message }] },
            },
          ],
        },
        { status: 400 },
      )
    const response = await asMember('POST', 'transactions', { type: 'sell', quantity: 9 })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      code: 'trade-too-many',
      error: message,
      fields: { quantity: message },
    })
  })

  it('imports a list the member checked, and refuses one it cannot read', async () => {
    const recorded: unknown[] = []
    answers['GET /api/transactions'] = page([])
    answers['GET /api/holdings'] = page([
      { id: 4, name: 'Vanguard', symbol: 'VWCE.DE', kind: 'etf', quantity: 5, valuation: 'market' },
    ])
    answers['POST /api/transactions/import'] = () => {
      const { body } = calls.at(-1) as CmsCall
      const { entries } = body as { entries: { requestId: string }[] }
      recorded.push(...entries)
      return Response.json({ outcomes: entries.map(({ requestId }) => ({ requestId })) })
    }
    const sendForm = (fields: readonly (readonly [string, string])[]) => {
      const form = new FormData()
      for (const [name, value] of fields) {
        form.append(name, value)
      }
      return asMember('POST', 'transactions/import', form)
    }
    const text = [
      'Date;Type;Symbol;Quantity;Total;Currency',
      '2025-03-14;Buy;VWCE;3;300,50;EUR',
      '2025-04-15;Buy;VWCE;2;210,25;EUR',
      '2025-05-16;Buy;ZZZZ;2;50,25;EUR',
    ].join('\n')

    const first = (await (
      await sendForm([
        ['intent', 'check'],
        ['text', text],
      ])
    ).json()) as {
      state: string
      review: HistoryReview
    }
    expect(first.state).toBe('review')
    expect(first.review.rows.map(({ state }) => state)).toEqual(['new', 'new', 'no-holding'])
    expect(first.review.instruments.map(({ holdingId }) => holdingId)).toEqual([4, null])

    const answersOf = { ...historyAnswersOf(first.review), leftOut: [1] }
    const saved = await sendForm(historyFields(first.review, answersOf, 'save'))
    expect(await saved.json()).toEqual({ state: 'saved', count: 1 })
    expect(recorded).toMatchObject([
      {
        holding: 4,
        type: 'buy',
        quantity: 3,
        amount: 300.5,
        requestId: `${first.review.importId}:0`,
      },
    ])

    // The other name was picked after the check, so the rows are shown again before a save.
    const picked = { ...answersOf, holdings: { ...answersOf.holdings, zzzz: 4 } }
    const again = (await (await sendForm(historyFields(first.review, picked, 'save'))).json()) as {
      notice: unknown
      review: HistoryReview
    }
    expect(again.notice).toEqual({ code: 'read-again' })
    expect(again.review.rows.map(({ state }) => state)).toEqual(['new', 'left-out', 'new'])
    expect(recorded).toHaveLength(1)

    const none = { ...historyAnswersOf(first.review), leftOut: [0, 1] }
    expect(await (await sendForm(historyFields(first.review, none, 'save'))).json()).toMatchObject({
      notice: { code: 'import-nothing' },
    })

    // The answer to that save was lost: its row is there now, though another one is still left out.
    answers['GET /api/transactions'] = page([
      {
        id: 1,
        holding: 4,
        type: 'buy',
        date: '2025-03-14T00:00:00.000Z',
        quantity: 3,
        amount: 300.5,
        currency: 'EUR',
      },
    ])
    expect(
      await (await sendForm(historyFields(first.review, answersOf, 'save'))).json(),
    ).toMatchObject({ notice: { code: 'import-recorded' } })

    // A ledger that stops answering leaves the rows to save again, and says which.
    answers['GET /api/transactions'] = page([])
    answers['POST /api/transactions/import'] = () => {
      throw new Error('no answer')
    }
    const unsaved = (await (
      await sendForm(historyFields(first.review, answersOf, 'save'))
    ).json()) as { notice: unknown; review: HistoryReview }
    expect(unsaved.notice).toEqual({ code: 'partly-saved', saved: 0, of: 1 })
    expect(unsaved.review.rows[0]?.failure?.code).toBe('row-not-saved')
    expect(unsaved.review.importId).toBe(first.review.importId)

    const refused = await sendForm([
      ['intent', 'check'],
      ['text', ' '],
    ])
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({ code: 'import-empty' })
  })

  it('adds the holdings that a list of trades names, with the symbols of their ISINs', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', (input: string) => {
      const isin = new URL(input).searchParams.get('q') ?? ''
      urls.push(isin)
      const symbols = isin === 'US0378331005' ? ['AAPL'] : ['VOW3.DE', 'VOW3.VI']
      return Promise.resolve(
        Response.json({
          quotes: symbols.map((symbol) => ({ symbol, quoteType: 'EQUITY', shortname: 'Found' })),
        }),
      )
    })
    answers['GET /api/transactions'] = page([])
    answers['GET /api/holdings'] = page([])
    const added: { planKey?: string; rows: { symbol: string; quantity: number }[] }[] = []
    answers['POST /api/holdings/import'] = () => {
      const body = (calls.at(-1) as CmsCall).body as (typeof added)[number]
      added.push(body)
      const lines = body.rows.map((row, at) => ({
        ...row,
        row: at + 1,
        ...(row.symbol === '' ? { action: 'problem', problem: 'value' } : { action: 'create' }),
      }))
      return Response.json({
        lines,
        notListed: [],
        planKey: 'plan-1',
        outcomes:
          body.planKey === undefined
            ? null
            : body.rows.map((_, at) => ({ row: at + 1, holdingId: 40 + at })),
      })
    }
    const recorded: { holding: number }[] = []
    answers['POST /api/transactions/import'] = () => {
      const { entries } = (calls.at(-1) as CmsCall).body as {
        entries: { requestId: string; holding: number }[]
      }
      recorded.push(...entries)
      return Response.json({ outcomes: entries.map(({ requestId }) => ({ requestId })) })
    }
    const configured = env({ SEARCH_LIMITER: { limit: () => Promise.resolve({ success: true }) } })
    const step = async (fields: readonly (readonly [string, string])[]) => {
      const form = new FormData()
      for (const [name, value] of [...fields, [CAN_ADD, '1'] as const]) {
        form.append(name, value)
      }
      const response = await asMember('POST', 'transactions/import', form, {}, configured)
      return (await response.json()) as { state: string; review: HistoryReview }
    }
    const text = [
      'Date;Type;Name;ISIN;Quantity;Total;Currency',
      '2025-03-14;Buy;Apple;US0378331005;3;300,50;EUR',
      '2025-04-15;Buy;Volkswagen;DE0007664039;2;210,25;EUR',
    ].join('\n')

    const first = (
      await step([
        ['intent', 'check'],
        ['text', text],
      ])
    ).review
    expect(first.additions?.holdings).toMatchObject([
      { name: 'Apple', quantity: 3, adding: true, problem: 'needs-symbol' },
      { name: 'Volkswagen', quantity: 2, adding: true, problem: 'needs-symbol' },
    ])
    expect(first.additions?.search).toEqual({ asked: [], toFind: 2, last: null })
    expect(first.rows.map(({ blocked }) => blocked)).toEqual([true, true])
    expect(urls).toEqual([])

    const second = (await step(historyFields(first, historyAnswersOf(first), FIND_SYMBOLS))).review
    expect(urls).toEqual(['US0378331005', 'DE0007664039'])
    expect(second.additions?.holdings).toMatchObject([
      { symbol: 'AAPL', problem: null, listing: { found: 'Found' } },
      { symbol: '', problem: 'needs-symbol', listing: { several: ['VOW3.DE', 'VOW3.VI'] } },
    ])
    expect(second.additions?.search).toEqual({
      asked: ['DE0007664039 VOW3.DE VOW3.VI'],
      toFind: 0,
      last: { found: 1, left: 0, stopped: null },
    })

    // One listing is picked from several, and the other holding is left out.
    const answered = historyAnswersOf(second)
    const picked = {
      ...answered,
      additions: {
        0: { symbol: 'AAPL', kind: 'stock', adding: false },
        1: { symbol: 'VOW3.DE', kind: 'stock', adding: true },
      },
    } as const
    const third = (await step(historyFields(second, picked, 'check'))).review
    expect(third.rows.map(({ state, blocked }) => [state, blocked])).toEqual([
      ['no-holding', false],
      ['new', false],
    ])
    expect(await step(historyFields(third, historyAnswersOf(third), 'save'))).toEqual({
      state: 'saved',
      count: 1,
    })
    expect(added.at(-1)).toMatchObject({
      planKey: 'plan-1',
      rows: [{ symbol: 'VOW3.DE', quantity: 2 }],
    })
    expect(recorded).toMatchObject([{ holding: 40 }])
  })

  it('saves the other rows while a holding to add is in the account already', async () => {
    const held = (id: number, account: number, symbol: string) => ({
      ...{ id, account, symbol, name: symbol },
      ...{ kind: 'stock', quantity: 1, valuation: 'market' },
    })
    answers['GET /api/accounts'] = page([7, 8].map((id) => ({ id, name: `Broker ${id}` })))
    answers['GET /api/transactions'] = page([])
    answers['GET /api/holdings'] = page([
      held(1, 7, 'AAPL'),
      held(2, 8, 'AAPL'),
      held(3, 7, 'MSFT'),
    ])
    answers['POST /api/transactions/import'] = () => {
      const { entries } = (calls.at(-1) as CmsCall).body as { entries: { requestId: string }[] }
      return Response.json({ outcomes: entries.map(({ requestId }) => ({ requestId })) })
    }
    const step = async (fields: readonly (readonly [string, string])[]) => {
      const form = new FormData()
      for (const [name, value] of [...fields, [CAN_ADD, '1'] as const]) {
        form.append(name, value)
      }
      const response = await asMember('POST', 'transactions/import', form)
      return (await response.json()) as { state: string; review: HistoryReview }
    }
    const text = [
      'Date;Type;Symbol;Quantity;Total;Currency',
      '2025-03-14;Buy;AAPL;3;300,50;EUR',
      '2025-04-15;Buy;MSFT;1;210,25;EUR',
    ].join('\n')
    const first = (await step([['text', text]])).review
    expect(first.additions?.holdings).toMatchObject([{ alike: true, adding: false }])
    const answered = historyAnswersOf(first)
    const ticked = {
      ...answered,
      account: 7,
      additions: { 0: { symbol: 'AAPL', kind: 'stock', adding: true } },
    } as const
    const second = (await step(historyFields(first, ticked, 'check'))).review
    expect(second.additions).toMatchObject({ planKey: '', holdings: [{ problem: 'in-account' }] })
    expect(second.rows.map(({ blocked }) => blocked)).toEqual([true, false])
    const saved = await step(historyFields(second, historyAnswersOf(second), 'save'))
    expect(saved).toMatchObject({ notice: { code: 'partly-saved', saved: 1, of: 2 } })
    expect(saved.review.rows[0]?.failure?.code).toBe('row-holding-not-added')
  })

  it('offers no new holdings to an app that cannot show them', async () => {
    answers['GET /api/transactions'] = page([])
    answers['GET /api/holdings'] = page([])
    const form = new FormData()
    form.append(
      'text',
      'Date;Type;Symbol;Quantity;Total;Currency\n2025-03-14;Buy;AAPL;3;300,50;EUR',
    )
    const answer = (await (await asMember('POST', 'transactions/import', form)).json()) as {
      review: HistoryReview
    }
    expect(answer.review.rows[0]?.state).toBe('no-holding')
    expect(answer.review).not.toHaveProperty('additions')
  })

  it('finds the symbols of a list of holdings by ISIN for the phone', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        Response.json({ quotes: [{ symbol: 'AAPL', quoteType: 'EQUITY', shortname: 'Apple' }] }),
      ),
    )
    answers['GET /api/holdings'] = page([])
    answers['POST /api/holdings/import'] = () => {
      const { rows } = (calls.at(-1) as CmsCall).body as { rows: object[] }
      const lines = rows.map((row, at) => ({
        ...row,
        row: at + 1,
        action: 'problem',
        problem: 'value',
      }))
      return Response.json({ lines, notListed: [], planKey: 'plan-1', outcomes: null })
    }
    const configured = env({ SEARCH_LIMITER: { limit: () => Promise.resolve({ success: true }) } })
    const step = async (fields: readonly (readonly [string, string])[]) => {
      const form = new FormData()
      for (const [name, value] of fields) {
        form.append(name, value)
      }
      const response = await asMember('POST', 'holdings/import', form, {}, configured)
      return ((await response.json()) as { review: HoldingsReview }).review
    }
    const first = await step([
      ['intent', 'check'],
      ['account', ''],
      ['text', 'Name;ISIN;Quantity\nApple;US0378331005;3'],
    ])
    expect(first.search).toEqual({ asked: [], toFind: 1, last: null })
    const second = await step(holdingsFields(first, holdingsAnswersOf(first), FIND_SYMBOLS))
    expect(second.rows[0]).toMatchObject({
      symbol: 'AAPL',
      kind: 'stock',
      listing: { found: 'Apple' },
    })
    expect(second.search).toMatchObject({ toFind: 0, last: { found: 1, left: 0, stopped: null } })
  })

  it('imports the holdings a member checked, and says what was not saved', async () => {
    const base = (row: number, symbol: string) => ({ row, name: symbol, symbol })
    let plan: Record<string, unknown> = {
      lines: [
        { ...base(1, 'VWCE.DE'), action: 'unchanged', holdingId: 4 },
        { ...base(2, 'ZZZZ'), action: 'problem', problem: 'symbol' },
      ],
      notListed: [{ id: 9, name: 'Gold' }],
      planKey: 'plan-1',
      outcomes: null,
    }
    const asked: Record<string, unknown>[] = []
    answers['POST /api/holdings/import'] = () => {
      asked.push((calls.at(-1) as CmsCall).body as Record<string, unknown>)
      return Response.json(plan)
    }
    const sendForm = (fields: readonly (readonly [string, string])[]) => {
      const form = new FormData()
      for (const [name, value] of fields) {
        form.append(name, value)
      }
      return asMember('POST', 'holdings/import', form)
    }
    const text = ['Symbol;Quantity;Kind', 'AAPL;1;Stock', 'VWCE.DE;5;ETF', 'ZZZZ;2;Stock'].join(
      '\n',
    )
    const first = (await (
      await sendForm([
        ['intent', 'check'],
        ['account', '7'],
        ['text', text],
      ])
    ).json()) as { state: string; review: HoldingsReview }
    expect(first.state).toBe('review')
    expect(asked[0]).toMatchObject({ accountId: 7 })
    expect(first.review).toMatchObject({ account: 7, planKey: 'plan-1', notListed: ['Gold'] })

    // The numbers of a plan count only the rows that were sent, so they move when one is left out.
    const picked: HoldingsAnswers = {
      ...holdingsAnswersOf(first.review),
      leftOut: [0],
      symbols: { ...holdingsAnswersOf(first.review).symbols, 2: 'ZZZ.DE' },
      kinds: { ...holdingsAnswersOf(first.review).kinds, 2: 'etf' },
    }
    const second = (await (
      await sendForm(holdingsFields(first.review, picked, 'check'))
    ).json()) as {
      review: HoldingsReview
    }
    expect(asked[1]).toMatchObject({
      rows: [{ symbol: 'VWCE.DE' }, { symbol: 'ZZZ.DE', kind: 'etf' }],
    })
    expect(asked[1]).not.toHaveProperty('planKey')
    expect(second.review.rows.map(({ included, line }) => [included, line?.action])).toEqual([
      [false, undefined],
      [true, 'unchanged'],
      [true, 'problem'],
    ])

    plan = {
      ...plan,
      outcomes: [
        { row: 1, holdingId: 4 },
        { row: 2, failure: 'This row could not be saved.' },
      ],
    }
    const kept = holdingsAnswersOf(second.review)
    const partly = (await (await sendForm(holdingsFields(second.review, kept, 'save'))).json()) as {
      review: HoldingsReview
      notice: unknown
    }
    expect(asked[2]).toMatchObject({ planKey: 'plan-1' })
    expect(partly.notice).toEqual({ code: 'partly-saved', saved: 1, of: 2 })
    expect(partly.review.rows.map(({ failure }) => failure?.code)).toEqual([
      undefined,
      undefined,
      'row-not-saved',
    ])

    // The check after a save may get no answer. What was saved is still said.
    const whole = answers['POST /api/holdings/import']
    answers['POST /api/holdings/import'] = () => {
      if (((calls.at(-1) as CmsCall).body as { planKey?: string }).planKey === undefined) {
        throw new Error('no answer')
      }
      return Response.json(plan)
    }
    const unchecked = await sendForm(holdingsFields(second.review, kept, 'save'))
    expect(await unchecked.json()).toMatchObject({
      notice: { code: 'partly-saved', saved: 1, of: 2 },
      review: { planKey: '' },
    })
    const noAnswer = await sendForm(holdingsFields(second.review, kept, 'check'))
    expect(await noAnswer.json()).toMatchObject({ code: 'unavailable' })
    answers['POST /api/holdings/import'] = whole

    plan = { ...plan, outcomes: [{ row: 1, holdingId: 4 }] }
    expect(await (await sendForm(holdingsFields(second.review, kept, 'save'))).json()).toEqual({
      state: 'saved',
      count: 1,
    })

    const none = await sendForm(
      holdingsFields(second.review, { ...kept, leftOut: [0, 1, 2] }, 'check'),
    )
    expect(await none.json()).toMatchObject({ notice: { code: 'import-nothing' } })

    const empty = await sendForm([['text', ' ']])
    expect(empty.status).toBe(400)
    expect(await empty.json()).toMatchObject({ code: 'import-empty' })
  })

  it('names an attached document as it was called on the phone', async () => {
    answers['POST /api/artifacts'] = () => Response.json({ doc: { id: 9 } }, { status: 201 })
    const form = new FormData()
    form.append('type', 'other')
    form.append('file', new File(['x'], 'raport%20anual.pdf', { type: 'application/pdf' }))

    expect((await asMember('POST', 'research/3/artifacts', form)).status).toBe(201)
    const { body } = calls.at(-1) as CmsCall
    expect(((body as FormData).get('file') as File).name).toBe('raport anual.pdf')
  })

  it('has no transactions to show for a debt', async () => {
    answers['GET /api/holdings'] = page([{ ...holding, kind: 'liability' }])
    answers['GET /api/transactions'] = page([])

    expect((await asMember('GET', 'holdings/4/transactions')).status).toBe(404)
  })

  it('dates a hand-written value by the clock of the server', async () => {
    answers['GET /api/holdings/4'] = () => Response.json(holding)
    answers['PATCH /api/holdings/4'] = () => Response.json({ doc: { id: 4 } })

    const response = await asMember(
      'POST',
      'holdings/4/confirm-value',
      {},
      { 'x-expected-updated-at': 'opened' },
    )

    expect(response.status).toBe(200)
    expect(sent().at(-1)).toEqual({
      method: 'PATCH',
      path: '/api/holdings/4',
      body: { manualValue: { amount: 100, currency: 'EUR', asOf: NOW.toISOString() } },
    })
    expect(calls.at(-1)?.headers.get('x-expected-updated-at')).toBe('opened')
    expect((await asMember('POST', 'holdings/99/confirm-value', {})).status).toBe(404)
  })

  describe('sectors and countries', () => {
    const fund = {
      id: 4,
      name: 'World',
      kind: 'etf',
      symbol: 'VWCE.DE',
      quantity: 1,
      valuation: 'manual',
      manualValue: { amount: 1000, currency: 'EUR', asOf: '2026-12-14T00:00:00.000Z' },
      sectors: { technology: 25 },
      countries: null,
      updatedAt: '2026-12-01T00:00:00.000Z',
    }
    const stock = { ...fund, id: 5, name: 'Siemens', kind: 'stock', symbol: 'SIE.DE' }

    beforeEach(() => {
      answers['GET /api/holdings'] = page([
        fund,
        { ...stock, sectors: null, countries: { DE: 100 } },
        { ...stock, id: 6, name: 'Bond', kind: 'bond', symbol: null },
      ])
      answers['GET /api/accounts'] = page([])
      answers[`GET ${MARKET_LATEST_PATH}`] = () => Response.json(MARKET)
      answers['PATCH /api/holdings/4'] = () => Response.json({ doc: { id: 4 } })
    })

    it('names the parts in the language of the phone', async () => {
      const body = await (await asMember('GET', 'exposure?lang=ro')).json()
      expect(body).toMatchObject({
        currency: 'EUR',
        total: 2000,
        sectors: {
          parts: [{ key: 'technology', value: 250, label: 'Tehnologie' }],
          unknown: 1750,
        },
        countries: { parts: [{ key: 'DE', value: 1000, label: 'Germania' }], unknown: 1000 },
        missing: [
          { id: 4, name: 'World', value: 1000, lacks: ['countries'] },
          { id: 5, name: 'Siemens', value: 1000, lacks: ['sectors'] },
        ],
        look: { hasFunds: true, compared: 0, unread: [{ id: 4, name: 'World' }] },
      })
    })

    it('opens a fund as a list and a company as a choice', async () => {
      expect(await (await asMember('GET', 'holdings/4/exposure')).json()).toEqual({
        id: 4,
        name: 'World',
        isStock: false,
        kept: 0,
        updatedAt: fund.updatedAt,
        written: [
          { field: 'sectors', text: 'Technology 25', borrowed: false, options: null },
          { field: 'countries', text: '', borrowed: false, options: null },
        ],
      })
      const company = (await (await asMember('GET', 'holdings/5/exposure?lang=ro')).json()) as {
        written: { text: string; options: unknown[] }[]
      }
      expect(company.written[1]?.text).toBe('DE')
      expect(company.written[1]?.options).toContainEqual({
        value: 'DE',
        label: 'Germania',
        also: ['DE'],
      })
      expect((await asMember('GET', 'holdings/6/exposure')).status).toBe(404)
    })

    it('saves what was written on the version it was opened on', async () => {
      const saved = await asMember(
        'POST',
        'holdings/4/exposure',
        { sectors: 'Tehnologie 25,5', countries: '' },
        { [EXPECTED_UPDATED_AT_HEADER]: fund.updatedAt },
      )
      expect(saved.status).toBe(200)
      const last = calls.at(-1)
      expect(last?.body).toEqual({ sectors: { technology: 25.5 }, countries: null })
      expect(last?.headers.get(EXPECTED_UPDATED_AT_HEADER)).toBe(fund.updatedAt)
    })

    it('reads the file of a fund, and keeps its companies with the next save', async () => {
      const readFile = (text: string) => {
        const form = new FormData()
        form.append('file', new File([text], 'fund.csv', { type: 'text/csv' }))
        return asMember('POST', 'holdings/4/fund-file?lang=ro', form)
      }
      const lines = [
        'Name,ISIN,Weight (%),Sector,Country',
        'Apple Inc,US0378331005,60,Information Technology,United States',
        'Toyota Motor Corp,JP3633400001,40,Consumer Discretionary,Japan',
      ].join('\n')
      const read = (await (await readFile(lines)).json()) as {
        contents: string
        sectors: string
        countries: string
      }
      expect(read).toMatchObject({ fund: { count: 2, kept: 2, missing: [], unknown: [] } })
      expect(read.countries).toContain('Statele Unite')
      expect(sent()).toEqual([])

      const { sectors, countries, contents } = read
      const save = (body: Record<string, unknown>) =>
        asMember('POST', 'holdings/4/exposure', { sectors, countries, ...body })
      await save({ contents })
      expect(calls.at(-1)?.body).toMatchObject({
        countries: { US: 60, JP: 40 },
        contents: [{ name: 'Apple Inc', weight: 60 }, { weight: 40 }],
      })
      await save({ contents: null })
      expect(calls.at(-1)?.body).toMatchObject({ contents: null })
      await save({})
      expect(calls.at(-1)?.body).not.toHaveProperty('contents')

      const refused = await readFile('a,b\n1,2')
      expect(refused.status).toBe(400)
      expect(await refused.json()).toMatchObject({ code: 'fund-headings' })
    })

    it('leaves a list lent by another holding where it is', async () => {
      const lent = { 'lent-sectors': 'Tehnologie 25', countries: 'Japonia 5' }
      await asMember('POST', 'holdings/4/exposure', { ...lent, sectors: 'Tehnologie 25' })
      expect(calls.at(-1)?.body).toEqual({ countries: { JP: 5 } })
      const cleared = await asMember('POST', 'holdings/4/exposure', { ...lent, sectors: '' })
      expect(await cleared.json()).toMatchObject({ code: 'exposure-lent' })
    })

    it.each([
      ['Narnia 5', 'exposure-name', 'Narnia 5'],
      ['Japan 500', 'exposure-share', 'Japan 500'],
      ['Japan 5 6', 'exposure-numbers', 'Japan 5 6'],
      ['Japan 5\nJapan 6', 'exposure-repeated', 'Japan 6'],
      ['Japan 60\nChina 70', 'exposure-sum-countries', '130'],
    ])('says why it cannot read %j', async (countries, code, about) => {
      const refused = await asMember('POST', 'holdings/4/exposure', { sectors: '', countries })
      expect(refused.status).toBe(400)
      expect(await refused.json()).toMatchObject({ code, about })
    })

    it('never takes a missing list for an empty one', async () => {
      const refused = await asMember('POST', 'holdings/4/exposure', { sectors: 'Energy 5' })
      expect(refused.status).toBe(400)
      expect(sent()).toEqual([])
    })
  })

  it('lists the dividends to record, and skips the one the member names', async () => {
    const paying = {
      ...holding,
      kind: 'stock',
      symbol: 'KO',
      valuation: 'price-feed',
      quantity: 10,
      createdAt: '2026-01-02T09:00:00.000Z',
    }
    answers['GET /api/holdings/4'] = () => Response.json(paying)
    answers['GET /api/holdings'] = page([paying])
    answers['GET /api/transactions'] = page([])
    answers['PATCH /api/holdings/4'] = () => Response.json({ doc: { id: 4 } })
    answers[`GET ${MARKET_LATEST_PATH}`] = () =>
      Response.json({
        prices: [
          {
            symbol: 'KO',
            price: 60,
            currency: 'USD',
            dividendDay: '2026-12-01T00:00:00.000Z',
            dividendAmount: 0.5,
          },
        ],
        fxRates: [],
      })
    const due = { holdingId: 4, day: '2026-12-01', perUnit: 0.5, units: 10, amount: 5 }
    for (const screen of ['holdings', 'holdings/4/transactions']) {
      expect(await (await asMember('GET', screen)).json()).toMatchObject({ dividends: [due] })
    }
    expect(await (await asMember('GET', 'dashboard')).json()).toMatchObject({ dividendCount: 1 })

    const skip = (day: unknown) => asMember('POST', 'holdings/4/skip-dividend', { day })
    expect((await skip('2026-12-01')).status).toBe(200)
    expect(calls.at(-1)?.body).toEqual({ dividendSkipped: '2026-12-01T00:00:00.000Z' })
    const other = await skip('2026-11-01')
    expect(await other.json()).toMatchObject({ code: 'dividend-not-listed' })
    expect((await skip(5)).status).toBe(400)

    answers['GET /api/transactions'] = () => new Response('down', { status: 500 })
    expect(await (await asMember('GET', 'holdings')).json()).toMatchObject({ dividends: [] })
  })

  it('takes the answer to a split, and says when there is none to answer', async () => {
    const splitAt = '2026-12-10T14:30:00.000Z'
    const priced = {
      ...holding,
      symbol: 'NVDA',
      valuation: 'price-feed',
      quantity: 5,
      createdAt: '2026-01-02T09:00:00.000Z',
    }
    answers['GET /api/holdings/4'] = () => Response.json(priced)
    answers[`GET ${MARKET_LATEST_PATH}`] = () =>
      Response.json({
        prices: [{ symbol: 'NVDA', price: 10, currency: 'USD', splitAt, splitRatio: 10 }],
        fxRates: [],
      })
    answers['PATCH /api/holdings/4'] = () => Response.json({ doc: { id: 4 } })
    answers['GET /api/holdings'] = page([priced])
    const waiting = {
      holdingId: 4,
      name: 'Cash',
      symbol: 'NVDA',
      splitAt,
      ratio: 10,
      quantity: 5,
      adjusted: 50,
    }
    for (const screen of ['dashboard', 'holdings']) {
      expect(await (await asMember('GET', screen)).json()).toMatchObject({ splits: [waiting] })
    }
    const answer = (body: unknown) => asMember('POST', 'holdings/4/split', body)

    expect((await answer({ splitAt, quantity: 5, answer: 'applied' })).status).toBe(200)
    expect(sent().at(-1)?.body).toEqual({
      quantity: 50,
      splitDecisions: { [splitAt]: 'applied' },
      splitRatios: { [splitAt]: 10 },
    })

    const gone = await answer({
      splitAt: '2026-11-10T14:30:00.000Z',
      quantity: 5,
      answer: 'kept',
    })
    expect(gone.status).toBe(400)
    expect(await gone.json()).toMatchObject({ code: 'split-stale' })
    // The quantity was edited after the phone drew the question: 50 more would count it twice.
    const old = await answer({ splitAt, quantity: 0.5, answer: 'applied' })
    expect(await old.json()).toMatchObject({ code: 'split-stale' })
    answers['PATCH /api/holdings/4'] = () =>
      Response.json(
        { errors: [{ message: 'Newer.', data: { currentUpdatedAt: 'newer' } }] },
        { status: 409 },
      )
    const raced = await answer({ splitAt, quantity: 5, answer: 'applied' })
    expect(await raced.json()).toMatchObject({ code: 'split-stale' })
    expect((await answer({ splitAt, quantity: 5, answer: 'undo' })).status).toBe(400)
  })

  it('says why a holding cannot be watched, and hides one that is not the member’s', async () => {
    answers['GET /api/holdings/4'] = () => Response.json(holding)

    const manual = await asMember('GET', 'holdings/4/alerts')
    expect(await manual.json()).toMatchObject({ alerts: { unwatched: 'no-feed', price: null } })
    expect((await asMember('GET', 'holdings/99/alerts')).status).toBe(404)
  })

  it('says when the price beside a note has not been refreshed lately', async () => {
    const checkedAt = new Date(NOW.getTime() - 5 * 24 * 60 * 60 * 1000).toISOString()
    answers['GET /api/research/3'] = () => Response.json({ ...note, quoteSymbol: 'ASML.AS' })
    answers[`GET ${MARKET_LATEST_PATH}`] = () =>
      Response.json({
        prices: [
          {
            symbol: 'ASML.AS',
            price: 700,
            currency: 'EUR',
            fetchedAt: checkedAt,
            checkedAt,
            source: 'yahoo',
          },
        ],
        fxRates: [],
      })

    expect(await (await asMember('GET', 'research/3')).json()).toMatchObject({
      quote: { price: 700, checkedAt, stale: true },
    })
  })

  it('asks for the events of the month and type that were chosen', async () => {
    answers['GET /api/events'] = page([
      { id: 14, title: 'Results', date: '2026-10-21T00:00:00.000Z', type: 'earnings' },
    ])

    const response = await asMember('GET', 'calendar?month=2026-10&type=earnings')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ monthEvents: [{ id: 14 }], timeZone: 'UTC' })
    expect(calls.map(({ search }) => search)).toContainEqual(
      expect.objectContaining({
        'where[date][greater_than_equal]': '2026-10-01T00:00:00.000Z',
        'where[date][less_than]': '2026-11-01T00:00:00.000Z',
        'where[type][equals]': 'earnings',
      }),
    )
  })

  it('answers the return of the whole portfolio', async () => {
    answers['GET /api/holdings'] = page([])
    answers['GET /api/transactions'] = page([])
    answers['GET /api/market-history'] = page([])
    const response = await asMember('GET', 'return')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ whole: null, counted: [], leftOut: [] })
  })

  it('answers what one account holds, and only its return', async () => {
    answers['GET /api/accounts'] = page([
      {
        id: 3,
        name: 'Broker',
        type: 'broker',
        institution: 'XTB',
        currency: 'EUR',
        archived: false,
      },
    ])
    answers['GET /api/holdings'] = page([
      { ...holding, id: 4, account: 3, name: 'Inside', kind: 'stock' },
      { ...holding, id: 5, account: null, name: 'Outside' },
    ])
    answers['GET /api/transactions'] = page([])
    answers['GET /api/market-history'] = page([])
    const names = (body: unknown) =>
      (body as { groups: { rows: { name: string }[] }[] }).groups.flatMap(({ rows }) =>
        rows.map(({ name }) => name),
      )

    const inside = await (await asMember('GET', 'accounts/3')).json()
    expect(inside).toMatchObject({ account: { id: 3, name: 'Broker' }, whole: null })
    expect(names(inside)).toEqual(['Inside'])
    const direct = await (await asMember('GET', 'accounts/direct')).json()
    expect(direct).toMatchObject({ account: null })
    expect(names(direct)).toEqual(['Outside'])
    expect(await (await asMember('GET', 'return?account=3')).json()).toMatchObject({
      leftOut: [{ holdingId: 4 }],
    })
    for (const unknown of ['accounts/99', 'accounts/none', 'accounts/0']) {
      expect((await asMember('GET', unknown)).status).toBe(404)
    }
  })

  it('leaves the daily figures, which the phone does not show, out of the return', async () => {
    answers['GET /api/transactions'] = page([
      {
        id: 9,
        holding: 4,
        type: 'buy',
        date: '2026-06-01T00:00:00.000Z',
        quantity: 1,
        amount: 80,
        currency: 'EUR',
      },
    ])
    answers['GET /api/market-history'] = page([])
    const response = await asMember('GET', 'return')
    expect(await response.json()).toMatchObject({ overTime: null })
    expect(calls.map(({ path }) => path)).not.toContain('/api/price-history')
  })

  it('lists the transactions and income of every holding', async () => {
    answers['GET /api/transactions'] = page([
      {
        id: 9,
        holding: 4,
        type: 'dividend',
        date: new Date(NOW.getTime() - 50 * 86_400_000).toISOString(),
        quantity: null,
        amount: 12,
        currency: 'EUR',
      },
    ])
    answers['GET /api/price-history'] = page([])
    const response = await asMember('GET', 'activity')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      entries: [{ id: 9, holdingId: 4 }],
      names: [[4, holding.name]],
      symbols: [],
      income: { lastYear: 12, byHolding: [{ holdingId: 4, amount: 12 }] },
    })
  })

  it('keeps the language of the phone for the alert emails, once', async () => {
    const alert = { rule: 'crosses-below', threshold: 1, currency: 'EUR', holding: 4 }
    const languages = () =>
      sent()
        .filter(({ path }) => path === '/api/user-settings/31')
        .map(({ body }) => body)
    answers['POST /api/alerts'] = () => Response.json({ doc: { id: 5 } }, { status: 201 })
    answers['PATCH /api/user-settings/31'] = () => Response.json({ doc: { id: 31 } })

    expect((await asMember('POST', 'alerts', alert)).ok).toBe(true)
    expect(languages()).toEqual([])
    expect((await asMember('POST', 'alerts?lang=ro', alert)).ok).toBe(true)
    expect(languages()).toEqual([{ emailLanguage: 'ro' }])

    answers['GET /api/user-settings/mine'] = () => Response.json({ id: 31, emailLanguage: 'ro' })
    expect((await asMember('POST', 'alerts?lang=en', alert)).ok).toBe(true)
    expect(languages()).toHaveLength(1)
  })

  it('adds an older entry to those of a holding when the phone opens it', async () => {
    answers['GET /api/transactions'] = page(
      Array.from({ length: 205 }, (_, index) => ({
        id: 205 - index,
        holding: 4,
        type: 'interest',
        date: NOW.toISOString(),
        quantity: null,
        amount: 1,
        currency: 'EUR',
      })),
    )
    const idsOf = async (path: string): Promise<readonly number[]> => {
      const body = (await (await asMember('GET', path)).json()) as { entries: { id: number }[] }
      return body.entries.map(({ id }) => id)
    }
    expect(await idsOf('holdings/4/transactions')).toHaveLength(200)
    const opened = await idsOf('holdings/4/transactions?entry=2')
    expect(opened).toHaveLength(201)
    expect(opened.at(-1)).toBe(2)
  })

  it('leaves the days of expected dividends out, and sends every entry only when asked', async () => {
    const past = (days: number): string => new Date(NOW.getTime() - days * 86_400_000).toISOString()
    answers['GET /api/holdings'] = page([
      { ...holding, kind: 'stock', valuation: 'price-feed', symbol: 'ASML.AS' },
    ])
    answers['GET /api/price-history'] = page([
      {
        symbol: 'ASML.AS',
        currency: 'EUR',
        payouts: { [past(200).slice(0, 10)]: 2, [past(565).slice(0, 10)]: 2 },
        updatedAt: NOW.toISOString(),
      },
    ])
    const row = { id: 9, holding: 4, type: 'buy', date: past(90), quantity: 1, amount: 9 }
    answers['GET /api/transactions'] = () =>
      Response.json({ docs: [{ ...row, currency: 'EUR' }], totalDocs: 70, hasNextPage: false })

    const first = await (await asMember('GET', 'activity')).json()
    expect(first).toMatchObject({
      count: 70,
      expected: { total: 2, holdings: [{ holdingId: 4 }], dividends: [] },
    })
    calls.length = 0
    expect(await (await asMember('GET', 'activity?all=1')).json()).toMatchObject({ count: 1 })
    const reads = calls.filter(({ path }) => path === '/api/transactions')
    expect(reads.map(({ search }) => search['limit'])).not.toContain('50')
  })

  it('follows the return from day to day when the phone asks for it', async () => {
    answers['GET /api/transactions'] = page([])
    answers['GET /api/market-history'] = page([])
    const nothing = await asMember('GET', 'return/over-time?period=1y')
    expect(nothing.status).toBe(200)
    expect(await nothing.json()).toEqual({ overTime: null })

    answers['GET /api/holdings'] = page([
      { ...holding, valuation: 'price-feed', symbol: 'ASML.AS', quantity: 1, closedAt: null },
    ])
    answers['GET /api/transactions'] = page([
      {
        id: 9,
        holding: 4,
        type: 'buy',
        date: new Date(NOW.getTime() - 50 * 86_400_000).toISOString(),
        quantity: 1,
        amount: 80,
        currency: 'EUR',
      },
    ])
    answers[`GET ${MARKET_LATEST_PATH}`] = () =>
      Response.json({
        prices: [
          {
            symbol: 'ASML.AS',
            price: 100,
            currency: 'EUR',
            fetchedAt: NOW.toISOString(),
            checkedAt: NOW.toISOString(),
            source: 'yahoo',
          },
        ],
        fxRates: [],
      })
    const days = Object.fromEntries(
      Array.from({ length: 60 }, (_, ago) => [
        new Date(NOW.getTime() - ago * 86_400_000).toISOString().slice(0, 10),
        ago > 20 ? 80 : 100,
      ]),
    )
    answers['GET /api/price-history'] = page([{ symbol: 'ASML.AS', currency: 'EUR', days }])

    const response = await asMember('GET', 'return/over-time?period=1m')
    expect(await response.json()).toMatchObject({
      overTime: {
        holdings: 1,
        period: '1m',
        periods: [
          { key: '1m', total: 25 },
          { key: 'all', total: 25 },
        ],
        withoutPrices: [],
      },
    })
  })

  it('sends every open event for reminders with the view the phone opens with, and no other', async () => {
    answers['GET /api/events'] = page([
      { id: 14, title: 'Results', date: '2027-10-21T00:00:00.000Z', type: 'earnings' },
    ])

    const response = await asMember('GET', 'calendar')

    expect(await response.json()).toMatchObject({
      reminders: [{ id: 14 }],
      expected: { dividends: [] },
    })
    const open = calls.find(({ search }) => 'where[done][not_equals]' in search)?.search
    expect(open).toMatchObject({ limit: '30', sort: 'date' })

    for (const view of ['type=earnings', 'month=2027-10']) {
      const other = await asMember('GET', `calendar?${view}`)
      const answer = await other.json()
      expect(answer).not.toHaveProperty('reminders')
      expect(answer).not.toHaveProperty('expected')
    }
  })

  it('opens one event with the holding and note it belongs to', async () => {
    answers['GET /api/events/14'] = () =>
      Response.json({
        id: 14,
        title: 'Q4 Earnings',
        date: '2026-12-21T00:00:00.000Z',
        type: 'earnings',
        done: false,
        notes: 'Check backlog',
        repeats: 'quarterly',
        holding: 5,
        research: null,
        updatedAt: '2026-12-20T09:00:00.000Z',
      })

    const response = await asMember('GET', 'events/14')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      id: 14,
      title: 'Q4 Earnings',
      date: '2026-12-21',
      type: 'earnings',
      done: false,
      notes: 'Check backlog',
      repeats: 'quarterly',
      holdingId: 5,
      researchId: null,
      updatedAt: '2026-12-20T09:00:00.000Z',
    })
  })

  it('shows the settings, tags and API keys together', async () => {
    const response = await asMember('GET', 'settings')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      user: { id: 7 },
      settings: { id: 31, baseCurrency: 'EUR' },
      tags: [{ id: 8, name: 'Chips' }],
      apiKeys: { keys: [{ id: 5, label: 'Desk', operationsToday: 12 }], operationsToday: 12 },
    })
  })

  it("refreshes only this member's prices, and says when it must wait", async () => {
    const prices = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
    prices.mockResolvedValue(new Response('{}'))
    vi.stubGlobal('fetch', prices)
    const configured = env({ PRICES_DEV_URL: 'http://prices.test', REFRESH_TOKEN: 'test-token' })
    const refresh = () => asMember('POST', 'refresh-prices', undefined, {}, configured)

    expect(await (await refresh()).json()).toMatchObject({ state: 'ok' })
    expect(prices.mock.calls.map(([url, init]) => [url, init?.body])).toEqual([
      ['http://prices.test/refresh', JSON.stringify({ owner: 7 })],
    ])

    refreshLimit.mockResolvedValue({ success: false })
    expect((await refresh()).status).toBe(400)
    expect(refreshLimit).toHaveBeenLastCalledWith({ key: 'refresh-manual:7' })
    expect(prices).toHaveBeenCalledTimes(1)
  })
})

describe('finding a share or fund from the phone', () => {
  it('returns the listings, and answers with a code when the member searches too often', async () => {
    const yahoo = vi.fn<typeof fetch>()
    yahoo.mockImplementation(() =>
      Promise.resolve(
        Response.json({
          quotes: [{ symbol: 'AAPL', shortname: 'Apple Inc.', quoteType: 'EQUITY' }],
        }),
      ),
    )
    vi.stubGlobal('fetch', yahoo)
    const limit = vi.fn(() => Promise.resolve({ success: true }))
    const configured = env({ SEARCH_LIMITER: { limit } })
    const find = () => asMember('GET', 'instruments?q=apple', undefined, {}, configured)

    expect(await (await find()).json()).toEqual({
      matches: [{ symbol: 'AAPL', name: 'Apple Inc.', kind: 'stock', exchange: null }],
    })
    expect(limit).toHaveBeenCalledWith({ key: 'search:7' })

    limit.mockResolvedValue({ success: false })
    const refused = await find()
    expect(refused.status).toBe(429)
    expect(await refused.json()).toMatchObject({ code: 'search-busy' })
    expect(yahoo).toHaveBeenCalledTimes(1)
  })
})

describe('the export from the phone', () => {
  it('is the archive the CMS builds, and is never cached', async () => {
    answers['GET /api/users/export'] = () => new Response('PK-zip-bytes')

    const response = await asMember('POST', 'export')

    expect(response.status).toBe(200)
    expect(exportLimit).toHaveBeenCalledWith({ key: 'export:7' })
    expect(response.headers.get('Content-Type')).toBe('application/zip')
    expect(response.headers.get('Cache-Control')).toBe('private, no-store, max-age=0')
    expect(await response.text()).toBe('PK-zip-bytes')
  })

  it('is not built again within the minute', async () => {
    exportLimit.mockResolvedValue({ success: false })

    expect((await asMember('POST', 'export')).status).toBe(429)
    expect(sent()).toEqual([])
  })
})

describe('deleting the membership from the phone', () => {
  const confirmed = { confirmEmail: 'member@example.invalid', currentPassword: 'secret' }

  it.each([
    ['another address', { ...confirmed, confirmEmail: 'wrong@example.invalid' }, 'confirmEmail'],
    ['no password', { ...confirmed, currentPassword: '' }, 'currentPassword'],
  ])('asks the CMS nothing with %s', async (_name, body, field) => {
    const response = await asMember('POST', 'delete-membership', body)

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ fields: { [field]: expect.any(String) } })
    expect(sent()).toEqual([])
  })

  it('sends the password on for the CMS to check', async () => {
    answers['POST /api/users/delete-membership'] = () => Response.json({ ok: true })

    expect((await asMember('POST', 'delete-membership', confirmed)).status).toBe(200)
    expect(sent()).toEqual([
      {
        method: 'POST',
        path: '/api/users/delete-membership',
        body: { currentPassword: 'secret' },
      },
    ])
  })

  it('says so when the CMS refuses', async () => {
    answers['POST /api/users/delete-membership'] = () => new Response('{}', { status: 403 })

    expect((await asMember('POST', 'delete-membership', confirmed)).status).toBe(403)
  })
})
