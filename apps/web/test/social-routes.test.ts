import {
  ACCOUNT_SUSPENDED_CODE,
  APP_SURFACE_HEADER,
  FRONT_DOOR_HEADER,
  MEMBER_SURFACE,
  OTHER_MEMBER_CODE,
  REGISTRATION_FULL_CODE,
  TWO_STEP_REQUIRED_CODE,
} from '@portfolio/shared'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  openMobileAuthCode,
  parseMobileAuthParams,
  pkceChallengeOf,
} from '../app/lib/mobile-auth.server'
import {
  clearJwksCache,
  openAppleRevocationToken,
  openSocialState,
  type SocialAuthState,
  sealSocialState,
} from '../app/lib/social-auth.server'
import { finishSocialOAuth, startSocialOAuth } from '../app/lib/social-routes.server'
import { appleKey, type OidcSigner, oidcSigner } from './oidc'

const SECRET = 'test-signup-secret-32-bytes-minimum'
const ORIGIN = 'https://portofoliu.app'
const EXP = 4_000_000_000
const MOBILE_VERIFIER = 'mobile-verifier-0123456789-abcdefghijklmnopqrstuvwxyz'
const MOBILE_STATE = 'mobile-state-1'
const MEMBER = {
  id: 7,
  email: 'member@example.invalid',
  name: 'Alex',
  role: 'member',
  status: 'active',
}

const cms = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const limit = vi.fn<(options: { key: string }) => Promise<{ success: boolean }>>()
const provider = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

let signer: OidcSigner
let pem: string

beforeAll(async () => {
  signer = await oidcSigner()
  pem = (await appleKey()).pem
})

const env = (overrides: Record<string, unknown> = {}): Env =>
  ({
    SIGNUP_SECRET: SECRET,
    CMS: { fetch: cms },
    LOGIN_LIMITER: { limit },
    GOOGLE_CLIENT_ID: 'google-client',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    APPLE_SERVICES_ID: 'apple-services-id',
    APPLE_TEAM_ID: 'TEAM123456',
    APPLE_KEY_ID: 'KEY1234567',
    APPLE_PRIVATE_KEY: pem,
    ...overrides,
  }) as unknown as Env

const locationOf = (response: Response): string => response.headers.get('Location') ?? ''

const cookiesOf = (response: Response): string => response.headers.getSetCookie().join('\n')

const CLEARED_CSRF = '__Host-social-csrf=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0'

beforeEach(() => {
  vi.resetAllMocks()
  clearJwksCache()
  limit.mockResolvedValue({ success: true })
  cms.mockImplementation(() =>
    Promise.resolve(Response.json({ token: 'session-jwt', exp: EXP, user: MEMBER })),
  )
  vi.stubGlobal('fetch', provider)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('starting a social sign-in', () => {
  const start = (
    name: 'google' | 'apple',
    query: Record<string, string> = {},
    configured: Env = env(),
  ) =>
    startSocialOAuth(
      name,
      new Request(`${ORIGIN}/auth/${name}?${new URLSearchParams(query)}`),
      configured,
    )

  it('sends the browser to Google with the nonce, proof key and cookie its state is bound to', async () => {
    const response = await start('google', { next: '/research?tag=1' })
    const target = new URL(locationOf(response))
    const asked = Object.fromEntries(target.searchParams)
    const state = await openSocialState(SECRET, asked['state'] ?? '', 'google')

    expect(target.origin + target.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(asked).toMatchObject({
      client_id: 'google-client',
      redirect_uri: `${ORIGIN}/auth/google/callback`,
      response_type: 'code',
      code_challenge_method: 'S256',
      code_challenge: await pkceChallengeOf(state?.verifier ?? ''),
      nonce: state?.nonce,
    })
    expect(state).toMatchObject({ mode: 'web', next: '/research?tag=1' })
    expect(cookiesOf(response)).toBe(
      `__Host-social-csrf=${state?.csrf}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`,
    )
  })

  it('asks Apple for a form post, whose cookie has to travel cross-site', async () => {
    const response = await start('apple')
    const target = new URL(locationOf(response))
    const state = await openSocialState(SECRET, target.searchParams.get('state') ?? '', 'apple')

    expect(target.origin + target.pathname).toBe('https://appleid.apple.com/auth/authorize')
    expect(Object.fromEntries(target.searchParams)).toMatchObject({
      client_id: 'apple-services-id',
      redirect_uri: `${ORIGIN}/auth/apple/callback`,
      response_mode: 'form_post',
      nonce: state?.nonce,
    })
    expect(cookiesOf(response)).toContain('SameSite=None')
  })

  it('keeps no destination outside this site', async () => {
    const response = await start('google', { next: 'https://elsewhere.invalid/' })
    const sealed = new URL(locationOf(response)).searchParams.get('state') ?? ''

    expect((await openSocialState(SECRET, sealed, 'google'))?.next).toBe('/')
  })

  it('binds a sign-in from the app to its proof key and state, and sets no cookie', async () => {
    const challenge = await pkceChallengeOf(MOBILE_VERIFIER)
    const response = await start('google', {
      mode: 'mobile',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: MOBILE_STATE,
    })
    const sealed = new URL(locationOf(response)).searchParams.get('state') ?? ''

    expect(await openSocialState(SECRET, sealed, 'google')).toMatchObject({
      mode: 'mobile',
      mobileChallenge: challenge,
      mobileState: MOBILE_STATE,
      csrf: null,
    })
    expect(cookiesOf(response)).toBe('')
  })

  it('refuses a sign-in from the app that carries no proof key', async () => {
    const response = await start('google', { mode: 'mobile', state: MOBILE_STATE })

    expect(response.status).toBe(400)
    expect(response.headers.get('Location')).toBeNull()
  })

  it.each([
    ['web', {}, '/login?social=rate-limited'],
    [
      'mobile',
      { mode: 'mobile', state: MOBILE_STATE },
      `portofoliu://auth-callback?error=rate_limited&state=${MOBILE_STATE}`,
    ],
  ])('turns a %s caller over the limit away', async (_mode, query, location) => {
    limit.mockResolvedValue({ success: false })

    expect(locationOf(await start('google', query))).toBe(location)
    expect(limit).toHaveBeenCalledWith({ key: 'social-google:unknown' })
  })

  it.each([
    ['google', { GOOGLE_CLIENT_SECRET: '' }, {}, '/login?social=unavailable'],
    ['apple', { APPLE_PRIVATE_KEY: '' }, {}, '/login?social=unavailable'],
    [
      'google',
      { GOOGLE_CLIENT_ID: '' },
      { mode: 'mobile', state: MOBILE_STATE },
      `portofoliu://auth-callback?error=provider_unavailable&state=${MOBILE_STATE}`,
    ],
  ] as const)('says %s is unavailable when it is not configured', async (...row) => {
    const [name, missing, query, location] = row

    expect(locationOf(await start(name, query, env(missing)))).toBe(location)
  })
})

const WEB_STATE: SocialAuthState = {
  provider: 'google',
  nonce: 'nonce-1',
  verifier: 'google-verifier',
  next: '/research',
  mode: 'web',
  mobileChallenge: null,
  mobileState: null,
  csrf: 'csrf-token-1',
  member: null,
}

const claims = (changes: Record<string, unknown> = {}): Record<string, unknown> => {
  const now = Math.floor(Date.now() / 1000)
  return {
    iss: 'https://accounts.google.com',
    aud: 'google-client',
    sub: 'google-sub-42',
    email: 'member@example.invalid',
    email_verified: true,
    name: 'Alex',
    nonce: 'nonce-1',
    iat: now,
    exp: now + 300,
    ...changes,
  }
}

const TOKEN_ENDPOINTS: ReadonlySet<string> = new Set([
  'https://oauth2.googleapis.com/token',
  'https://appleid.apple.com/auth/token',
])

/** The provider as the callback meets it: an ID token for the code, and the published keys. */
const providerAnswers = (idToken: string, extra: Record<string, unknown> = {}): void => {
  provider.mockImplementation((url) =>
    Promise.resolve(
      Response.json(TOKEN_ENDPOINTS.has(url) ? { id_token: idToken, ...extra } : signer.jwks),
    ),
  )
}

const finish = async (
  options: {
    readonly name?: 'google' | 'apple'
    readonly state?: SocialAuthState
    readonly stateParam?: string
    readonly sealedAt?: Date
    readonly cookie?: string | null
    readonly code?: string | null
    readonly error?: string
    readonly user?: string
  } = {},
) => {
  const name = options.name ?? 'google'
  const sealed =
    options.stateParam ??
    (await sealSocialState(SECRET, options.state ?? WEB_STATE, options.sealedAt))
  const cookie = options.cookie === undefined ? '__Host-social-csrf=csrf-token-1' : options.cookie
  return finishSocialOAuth(
    name,
    new Request(`${ORIGIN}/auth/${name}/callback`, {
      headers: cookie === null ? {} : { Cookie: cookie },
    }),
    env(),
    {
      code: options.code === undefined ? 'provider-code' : options.code,
      stateParam: sealed,
      errorParam: options.error ?? null,
      appleUserJson: options.user ?? null,
    },
  )
}

const CONSENT = '/connect?ask=signed'

describe('a member signing in again to confirm something', () => {
  const again = { ...WEB_STATE, next: CONSENT, member: MEMBER.id }

  it('binds the sign-in to the member who asked for it', async () => {
    cms.mockImplementation(() => Promise.resolve(Response.json({ user: MEMBER })))
    const query = new URLSearchParams({ again: '1', next: CONSENT })
    const response = await startSocialOAuth(
      'google',
      new Request(`${ORIGIN}/auth/google?${query}`, {
        headers: { Cookie: '__Host-payload-token=session-jwt' },
      }),
      env(),
    )
    const sealed = new URL(locationOf(response)).searchParams.get('state') ?? ''

    expect(await openSocialState(SECRET, sealed, 'google')).toMatchObject({
      member: MEMBER.id,
      next: CONSENT,
    })
  })

  it('starts nothing for a session that has ended', async () => {
    cms.mockImplementation(() => Promise.resolve(Response.json({ user: null })))
    const query = new URLSearchParams({ again: '1', next: CONSENT })
    const response = await startSocialOAuth(
      'google',
      new Request(`${ORIGIN}/auth/google?${query}`),
      env(),
    )

    expect(locationOf(response)).toBe(`/login?ended=expired&next=${encodeURIComponent(CONSENT)}`)
  })

  it('returns there when the connection is over the limit', async () => {
    limit.mockResolvedValue({ success: false })

    expect(locationOf(await finish({ state: again }))).toBe(`${CONSENT}&social=rate-limited`)
  })

  it('names that member to the CMS and returns to the page that asked', async () => {
    providerAnswers(await signer.sign(claims()))
    const response = await finish({ state: again })

    expect(sentToCms()).toMatchObject({ member: MEMBER.id })
    expect(locationOf(response)).toBe(`${CONSENT}&social=confirmed`)
  })

  it.each(['server_error', 'temporarily_unavailable'])(
    'returns there without a new session when the provider answers %s',
    async (error) => {
      const response = await finish({ state: again, error })

      expect(locationOf(response)).toBe(`${CONSENT}&social=failed`)
      expect(cookiesOf(response)).not.toContain('payload-token')
      expect(cms).not.toHaveBeenCalled()
    },
  )

  it('returns there without a new session when they cancel or choose another account', async () => {
    const cancelled = await finish({ state: again, error: 'access_denied' })
    providerAnswers(await signer.sign(claims()))
    cms.mockResolvedValue(
      Response.json(
        { errors: [{ message: 'no', data: { code: OTHER_MEMBER_CODE } }] },
        { status: 403 },
      ),
    )
    const other = await finish({ state: again })

    expect(locationOf(cancelled)).toBe(`${CONSENT}&social=cancelled`)
    expect(locationOf(other)).toBe(`${CONSENT}&social=other-member`)
    expect(cookiesOf(other)).not.toContain('payload-token')
  })
})

const sentToCms = (): unknown => JSON.parse(String(cms.mock.calls[0]?.[1]?.body))

describe('finishing a social sign-in on the web', () => {
  it('exchanges the code, signs the member in and returns to where they were', async () => {
    providerAnswers(await signer.sign(claims()))
    const response = await finish()

    const [url, init] = provider.mock.calls[0] ?? []
    expect(url).toBe('https://oauth2.googleapis.com/token')
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      code: 'provider-code',
      client_id: 'google-client',
      client_secret: 'google-secret',
      redirect_uri: `${ORIGIN}/auth/google/callback`,
      grant_type: 'authorization_code',
      code_verifier: 'google-verifier',
    })

    expect(cms).toHaveBeenCalledTimes(1)
    const [cmsUrl, cmsInit] = cms.mock.calls[0] ?? []
    const headers = new Headers(cmsInit?.headers)
    expect(cmsUrl).toBe('https://cms.portofoliu.app/api/users/oauth-login')
    expect(cmsInit?.method).toBe('POST')
    expect(headers.get(FRONT_DOOR_HEADER)).toBe(SECRET)
    expect(headers.get(APP_SURFACE_HEADER)).toBe(MEMBER_SURFACE)
    expect(sentToCms()).toEqual({
      provider: 'google',
      subject: 'google-sub-42',
      email: 'member@example.invalid',
      emailVerified: true,
      name: 'Alex',
      revocationToken: null,
      member: null,
    })

    expect(response.status).toBe(303)
    expect(locationOf(response)).toBe('/research')
    expect(response.headers.getSetCookie()).toEqual([
      CLEARED_CSRF,
      expect.stringMatching(/^__Host-payload-token=session-jwt; HttpOnly; Secure; SameSite=Lax/),
    ])
  })

  it('tells the CMS when the provider has not confirmed the address', async () => {
    providerAnswers(await signer.sign(claims({ email_verified: false })))
    await finish()

    expect(sentToCms()).toMatchObject({ emailVerified: false })
  })

  it('takes the name and the revocation token only Apple sends', async () => {
    providerAnswers(
      await signer.sign(
        claims({ iss: 'https://appleid.apple.com', aud: 'apple-services-id', name: undefined }),
      ),
      { refresh_token: 'apple-refresh' },
    )
    const response = await finish({
      name: 'apple',
      state: { ...WEB_STATE, provider: 'apple', verifier: null },
      user: JSON.stringify({ name: { firstName: ' Ana ', lastName: 'Pop' } }),
    })
    const sent = sentToCms() as { name: string; provider: string; revocationToken: string }

    expect(sent).toMatchObject({ provider: 'apple', name: 'Ana Pop' })
    expect(await openAppleRevocationToken(SECRET, sent.revocationToken)).toEqual({
      refreshToken: 'apple-refresh',
      clientId: 'apple-services-id',
    })
    expect(locationOf(response)).toBe('/research')
  })

  it.each<[string, Parameters<typeof finish>[0]]>([
    ['the browser holds no sign-in cookie', { cookie: null }],
    ['the cookie is from another sign-in', { cookie: '__Host-social-csrf=csrf-token-2' }],
    ['the state names no cookie', { state: { ...WEB_STATE, csrf: null } }],
    ['the state was not sealed here', { stateParam: 'not-a-sealed-state' }],
    ['the state belongs to the other provider', { state: { ...WEB_STATE, provider: 'apple' } }],
    ['the state is over ten minutes old', { sealedAt: new Date(Date.now() - 601_000) }],
    ['the provider sent no code', { code: null }],
    ['the state carries no proof key', { state: { ...WEB_STATE, verifier: null } }],
  ])('asks the provider for nothing when %s', async (_case, options) => {
    providerAnswers(await signer.sign(claims()))
    const response = await finish(options)

    expect(locationOf(response)).toBe('/login?social=failed')
    expect(provider).not.toHaveBeenCalled()
    expect(cms).not.toHaveBeenCalled()
    expect(response.headers.getSetCookie()).toEqual([CLEARED_CSRF])
  })

  it.each([
    ['google', {}, WEB_STATE],
    [
      'apple',
      { iss: 'https://appleid.apple.com', aud: 'apple-services-id' },
      { ...WEB_STATE, provider: 'apple', verifier: null },
    ],
  ] as const)('signs nobody in on a %s token made for another sign-in', async (...row) => {
    const [name, issued, state] = row
    providerAnswers(await signer.sign(claims({ ...issued, nonce: 'nonce-2' })))
    const response = await finish({ name, state })

    expect(locationOf(response)).toBe('/login?social=failed')
    expect(cms).not.toHaveBeenCalled()
    expect(cookiesOf(response)).not.toContain('payload-token')
  })

  it('signs nobody in when the provider refuses the code', async () => {
    provider.mockResolvedValue(Response.json({ error: 'invalid_grant' }, { status: 400 }))
    const response = await finish()

    expect(locationOf(response)).toBe('/login?social=failed')
    expect(cms).not.toHaveBeenCalled()
  })

  it.each([
    ['google', 'access_denied', 'cancelled'],
    ['apple', 'user_cancelled_authorize', 'cancelled'],
    ['google', 'server_error', 'failed'],
    ['google', 'temporarily_unavailable', 'failed'],
    ['apple', 'invalid_request', 'failed'],
  ] as const)('opens no session when %s answers %s, and says %s', async (name, error, said) => {
    const response = await finish({ name, state: { ...WEB_STATE, provider: name }, error })

    expect(locationOf(response)).toBe(`/login?social=${said}`)
    expect(provider).not.toHaveBeenCalled()
    expect(cookiesOf(response)).not.toContain('payload-token')
  })

  it('turns a caller over the limit away before it reads the state', async () => {
    limit.mockResolvedValue({ success: false })
    const response = await finish()

    expect(locationOf(response)).toBe('/login?social=rate-limited')
    expect(limit).toHaveBeenCalledWith({ key: 'social-google-cb:unknown' })
    expect(provider).not.toHaveBeenCalled()
  })

  it.each([
    [403, { code: ACCOUNT_SUSPENDED_CODE }, '/account-suspended'],
    [409, { code: REGISTRATION_FULL_CODE }, '/login?social=full'],
    [400, null, '/login?social=failed'],
    [500, null, '/login?social=failed'],
  ])('opens no session on a %i from the CMS with %o', async (status, data, location) => {
    providerAnswers(await signer.sign(claims()))
    cms.mockResolvedValue(Response.json({ errors: [{ message: 'No.', data }] }, { status }))
    const response = await finish()

    expect(locationOf(response)).toBe(location)
    expect(response.headers.getSetCookie()).toEqual([CLEARED_CSRF])
  })
})

const asksForACode = () =>
  cms.mockResolvedValue(
    Response.json(
      {
        errors: [
          { message: 'A code.', data: { code: TWO_STEP_REQUIRED_CODE, challenge: 'sealed' } },
        ],
      },
      { status: 401 },
    ),
  )

const CHALLENGE = '__Host-two-step=sealed; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600'

describe('finishing a social sign-in of a member with two-step sign-in', () => {
  it('goes to the code page with the first step remembered, and no session', async () => {
    providerAnswers(await signer.sign(claims()))
    asksForACode()
    const response = await finish({ state: { ...WEB_STATE, next: '/holdings?kind=etf' } })

    expect(locationOf(response)).toBe('/login/code?next=%2Fholdings%3Fkind%3Detf')
    expect(response.headers.getSetCookie()).toEqual([CLEARED_CSRF, CHALLENGE])
  })

  it('goes on, for the app, to the page that hands the session over', async () => {
    providerAnswers(await signer.sign(claims()))
    asksForACode()
    const mobileChallenge = await pkceChallengeOf(MOBILE_VERIFIER)
    const response = await finish({
      cookie: null,
      state: {
        ...WEB_STATE,
        mode: 'mobile',
        csrf: null,
        mobileChallenge,
        mobileState: MOBILE_STATE,
      },
    })

    const target = new URL(locationOf(response), ORIGIN)
    expect(target.pathname).toBe('/login/code')
    const next = new URL(target.searchParams.get('next') ?? '', ORIGIN)
    expect(next.pathname).toBe('/mobile-auth')
    expect(parseMobileAuthParams(next.searchParams)).toEqual({
      challenge: mobileChallenge,
      state: MOBILE_STATE,
    })
    expect(response.headers.getSetCookie()).toEqual([CLEARED_CSRF, CHALLENGE])
  })
})

describe('finishing a social sign-in for the app', () => {
  const mobileState = async (): Promise<SocialAuthState> => ({
    ...WEB_STATE,
    mode: 'mobile',
    csrf: null,
    mobileChallenge: await pkceChallengeOf(MOBILE_VERIFIER),
    mobileState: MOBILE_STATE,
  })

  it('hands back a code only the app that started can open, and no session cookie', async () => {
    providerAnswers(await signer.sign(claims()))
    const response = await finish({ cookie: null, state: await mobileState() })
    const target = new URL(locationOf(response))
    const code = target.searchParams.get('code') ?? ''

    expect(`${target.protocol}//${target.host}`).toBe('portofoliu://auth-callback')
    expect(target.searchParams.get('state')).toBe(MOBILE_STATE)
    expect(target.href).not.toContain('session-jwt')
    expect(await openMobileAuthCode(SECRET, code, MOBILE_VERIFIER)).toEqual({
      token: 'session-jwt',
      exp: EXP,
      userId: 7,
    })
    expect(await openMobileAuthCode(SECRET, code, `${MOBILE_VERIFIER}x`)).toBeNull()
    expect(response.headers.getSetCookie()).toEqual([CLEARED_CSRF])
  })

  it.each([
    ['access_denied', 'access_denied'],
    ['user_cancelled_authorize', 'access_denied'],
    ['server_error', 'provider_error'],
    ['temporarily_unavailable', 'provider_error'],
  ])('tells the app %s from the provider as %s, without a session', async (error, told) => {
    const response = await finish({ cookie: null, state: await mobileState(), error })

    expect(locationOf(response)).toBe(
      `portofoliu://auth-callback?error=${told}&state=${MOBILE_STATE}`,
    )
    expect(response.headers.getSetCookie()).toEqual([CLEARED_CSRF])
    expect(cms).not.toHaveBeenCalled()
  })

  it.each([
    [403, { code: ACCOUNT_SUSPENDED_CODE }, 'account_suspended'],
    [409, { code: REGISTRATION_FULL_CODE }, 'registration_full'],
    [500, null, 'sign_in_failed'],
  ])('reports a %i from the CMS to the app', async (status, data, error) => {
    providerAnswers(await signer.sign(claims()))
    cms.mockResolvedValue(Response.json({ errors: [{ message: 'No.', data }] }, { status }))
    const response = await finish({ cookie: null, state: await mobileState() })

    expect(locationOf(response)).toBe(
      `portofoliu://auth-callback?error=${error}&state=${MOBILE_STATE}`,
    )
  })
})
