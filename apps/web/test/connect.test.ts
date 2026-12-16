import {
  type ApiKeyScope,
  CONSENT_GRANT_TTL_SECONDS,
  CONSENT_REQUEST_TTL_SECONDS,
  type ConsentRequest,
  MCP_ORIGIN,
  openConsentGrant,
  sealConsentRequest,
} from '@portfolio/shared'
import { newGrantKeypair, sealConsentGrant } from '@portfolio/shared/consent-signing'
import { RouterContextProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { cloudflareContext } from '../app/lib/context'
import { action, loader } from '../app/routes/connect'

const SECRET = 'an-mcp-consent-request-secret-shared-with-mcp'

const OTHER_SECRET = 'a-different-secret-of-the-very-same-length!!!'

const WEB = await newGrantKeypair()

const EMAIL = 'bob@example.invalid'

const USER_ID = 7

const TXN = 'txn-abc'

const REDIRECT_HOST = 'https://claude.ai'

const CLIENT_ID = 'client-1'

const A_SECOND = 1000

const FOUND = 302

const BAD_REQUEST = 400

const SESSION = { Cookie: '__Host-payload-token=a-session-token' }

const envOf = (secret: string, signingKey: string = WEB.signingKey): Env =>
  ({
    MCP_CONSENT_REQUEST_SECRET: secret,
    MCP_GRANT_SIGNING_KEY: signingKey,
    SIGNUP_SECRET: 'front-door-secret',
    CMS: {
      fetch: () =>
        Promise.resolve(
          Response.json({
            user: { id: USER_ID, email: EMAIL, role: 'member', status: 'active' },
          }),
        ),
    },
  }) as unknown as Env

const contextOf = (env: Env): RouterContextProvider => {
  const provider = new RouterContextProvider()
  provider.set(cloudflareContext, { env, ctx: {} as ExecutionContext })
  return provider
}

const askFor = (
  scope: ApiKeyScope,
  secondsAgo = 0,
  secret = SECRET,
  redirectHost = REDIRECT_HOST,
): Promise<string> =>
  sealConsentRequest(
    { clientId: CLIENT_ID, clientName: 'Claude', redirectHost, scope, txn: TXN },
    secret,
    new Date(Date.now() - secondsAgo * A_SECOND),
  )

const fromBase64Url = (segment: string): string =>
  atob(segment.replaceAll('-', '+').replaceAll('_', '/'))

const toBase64Url = (text: string): string =>
  btoa(text).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

const withHostEditedTo = (sealed: string, host: string): string => {
  const [body = '', signature = ''] = sealed.split('.')
  const claims = JSON.parse(fromBase64Url(body)) as Record<string, unknown>
  return `${toBase64Url(JSON.stringify({ ...claims, redirectHost: host }))}.${signature}`
}

const urlWith = (ask: string | null): string =>
  ask === null
    ? 'https://portofoliu.app/connect'
    : `https://portofoliu.app/connect?ask=${encodeURIComponent(ask)}`

type Asked = Awaited<ReturnType<typeof loader>>

const load = (env: Env, ask: string | null): Promise<Asked> =>
  loader({
    context: contextOf(env),
    params: {},
    request: new Request(urlWith(ask), { headers: SESSION }),
  } as never) as Promise<Asked>

const submitAt = async (env: Env, url: string, intent: string): Promise<Response> => {
  const form = new FormData()
  form.set('intent', intent)
  try {
    await action({
      context: contextOf(env),
      params: {},
      request: new Request(url, { body: form, headers: SESSION, method: 'POST' }),
    } as never)
  } catch (thrown) {
    return thrown as Response
  }
  throw new Error('the action answered without redirecting')
}

const submit = (env: Env, ask: string | null, intent: string): Promise<Response> =>
  submitAt(env, urlWith(ask), intent)

const grantIn = (response: Response): string =>
  new URL(response.headers.get('Location') ?? '').searchParams.get('grant') ?? ''

describe('the /connect loader', () => {
  it('reads the client, the destination and the scope out of the signed request', async () => {
    const asked = await load(envOf(SECRET), await askFor('read-write'))

    expect(asked.asking).toEqual({
      clientName: 'Claude',
      redirectHost: REDIRECT_HOST,
      scope: 'read-write',
    })
    expect(asked.email).toBe(EMAIL)
  })

  it.each(['http://127.0.0.1:8787', 'http://[::1]:8080', 'http://localhost:3000'])(
    'keeps the protocol and port for %s',
    async (redirectHost) => {
      const sealed = await askFor('read', 0, SECRET, redirectHost)
      expect((await load(envOf(SECRET), sealed)).asking?.redirectHost).toBe(redirectHost)
    },
  )

  it.each([
    'claude.ai',
    'http://claude.ai',
    'http://localhost.example',
    'https://claude.ai@other.example',
    'https://claude.ai/path',
    'ftp://127.0.0.1',
    'javascript:void(0)',
  ])('refuses to display or approve even a signed invalid address %s', async (redirectHost) => {
    const sealed = await askFor('read', 0, SECRET, redirectHost)
    expect((await load(envOf(SECRET), sealed)).asking).toBeNull()
    expect((await submit(envOf(SECRET), sealed, 'approve')).headers.get('Location')).toBe(
      '/connect',
    )
  })

  it('shows nothing to approve when the request names no destination at all', async () => {
    const hostless = await sealConsentRequest(
      {
        clientId: CLIENT_ID,
        clientName: 'Claude',
        scope: 'read',
        txn: TXN,
      } as unknown as ConsentRequest,
      SECRET,
      new Date(),
    )

    expect((await load(envOf(SECRET), hostless)).asking).toBeNull()
  })

  it('shows nothing to approve when the sealed destination is empty', async () => {
    const blank = await sealConsentRequest(
      { clientId: CLIENT_ID, clientName: 'Claude', redirectHost: '', scope: 'read', txn: TXN },
      SECRET,
      new Date(),
    )

    expect((await load(envOf(SECRET), blank)).asking).toBeNull()
  })

  it('shows nothing to approve when the destination was edited after sealing', async () => {
    const forged = withHostEditedTo(await askFor('read'), 'attacker.example')

    expect((await load(envOf(SECRET), forged)).asking).toBeNull()
  })

  it('shows nothing to approve when no request was carried at all', async () => {
    const asked = await load(envOf(SECRET), null)

    expect(asked.asking).toBeNull()
    expect(asked.email).toBe(EMAIL)
  })

  it('shows nothing to approve when the request was signed by someone else', async () => {
    const asked = await load(envOf(SECRET), await askFor('read', 0, OTHER_SECRET))

    expect(asked.asking).toBeNull()
  })

  it('shows nothing to approve once the request has lapsed', async () => {
    const stale = await askFor('read', CONSENT_REQUEST_TTL_SECONDS + 1)

    expect((await load(envOf(SECRET), stale)).asking).toBeNull()
  })

  it('shows nothing to approve when a grant is presented in place of a request', async () => {
    const grant = await sealConsentGrant(
      { clientId: CLIENT_ID, scope: 'read', txn: TXN, userId: USER_ID },
      WEB.signingKey,
      new Date(),
    )

    expect((await load(envOf(SECRET), grant)).asking).toBeNull()
  })

  it('shows nothing to approve when this worker holds no consent request secret', async () => {
    const ask = await askFor('read')

    expect((await load(envOf(''), ask)).asking).toBeNull()
  })

  it('never echoes the token it refused', async () => {
    const ask = await askFor('read', 0, OTHER_SECRET)
    const asked = await load(envOf(SECRET), ask)

    expect(JSON.stringify(asked)).not.toContain(ask)
  })
})

describe('approving on /connect', () => {
  it('sends the member back to the MCP server with a grant it can open', async () => {
    const response = await submit(envOf(SECRET), await askFor('read-write'), 'approve')
    const location = response.headers.get('Location') ?? ''

    expect(response.status).toBe(FOUND)
    expect(location.startsWith(`${MCP_ORIGIN}/callback?grant=`)).toBe(true)
    await expect(openConsentGrant(grantIn(response), WEB.publicKey, new Date())).resolves.toEqual({
      clientId: CLIENT_ID,
      scope: 'read-write',
      txn: TXN,
      userId: USER_ID,
    })
  })

  it('grants the scope and client that were signed, never ones named on the way in', async () => {
    const ask = await askFor('read')
    const at = `${urlWith(ask)}&scope=read-write&clientId=impostor`
    const response = await submitAt(envOf(SECRET), at, 'approve')

    expect(response.status).toBe(FOUND)
    const opened = await openConsentGrant(grantIn(response), WEB.publicKey, new Date())
    expect(opened?.scope).toBe('read')
    expect(opened?.clientId).toBe(CLIENT_ID)
  })

  it('seals a grant that lapses long before the request did', async () => {
    const response = await submit(envOf(SECRET), await askFor('read'), 'approve')
    const later = new Date(Date.now() + (CONSENT_GRANT_TTL_SECONDS + 1) * A_SECOND)

    expect(CONSENT_GRANT_TTL_SECONDS).toBeLessThan(CONSENT_REQUEST_TTL_SECONDS)
    await expect(openConsentGrant(grantIn(response), WEB.publicKey, later)).resolves.toBeNull()
  })

  it('refuses to grant anything for a request it cannot verify', async () => {
    const response = await submit(envOf(SECRET), await askFor('read', 0, OTHER_SECRET), 'approve')

    expect(response.headers.get('Location')).toBe('/connect')
  })

  it('refuses to grant anything once the request has lapsed', async () => {
    const stale = await askFor('read', CONSENT_REQUEST_TTL_SECONDS + 1)
    const response = await submit(envOf(SECRET), stale, 'approve')

    expect(response.headers.get('Location')).toBe('/connect')
  })
})

describe('declining on /connect', () => {
  it('lands on settings with a note, and seals nothing', async () => {
    const response = await submit(envOf(SECRET), await askFor('read-write'), 'decline')

    expect(response.headers.get('Location')).toBe('/settings?saved=connection-declined')
  })

  it('treats any answer that is not approval as a decline', async () => {
    const response = await submit(envOf(SECRET), await askFor('read'), '')

    expect(response.headers.get('Location')).toBe('/settings?saved=connection-declined')
  })
})

describe('a visitor with no session on /connect', () => {
  const anonymous = (env: Env, ask: string): Promise<unknown> =>
    loader({
      context: contextOf(env),
      params: {},
      request: new Request(urlWith(ask)),
    } as never)

  it('is sent to sign in with the whole request kept in the next parameter', async () => {
    const ask = await askFor('read')

    try {
      await anonymous(envOf(SECRET), ask)
      expect.unreachable()
    } catch (thrown) {
      const redirected = thrown as Response
      const next = new URL(redirected.headers.get('Location') ?? '', 'https://portofoliu.app')
      expect(next.pathname).toBe('/login')
      expect(next.searchParams.get('next')).toBe(`/connect?ask=${ask}`)
    }
  })
})

describe('an approval that carries no consent request secret', () => {
  it('refuses before it ever tries to sign', async () => {
    const ask = await askFor('read')
    const response = await submit(envOf(''), ask, 'approve')

    expect(response.headers.get('Location')).toBe('/connect')
    expect(response.status).not.toBe(BAD_REQUEST)
  })
})
