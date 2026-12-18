import {
  type ApiKeyScope,
  CONSENT_GRANT_TTL_SECONDS,
  CONSENT_REQUEST_TTL_SECONDS,
  type ConsentRequest,
  MCP_ORIGIN,
  openConsentDecline,
  openConsentGrant,
  sealConsentRequest,
} from '@portfolio/shared'
import { newGrantKeypair, sealConsentGrant } from '@portfolio/shared/consent-signing'
import { RouterContextProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { CONNECT_UNAVAILABLE, PASSWORD_NEEDED, WRONG_PASSWORD } from '../app/lib/connect'
import { cloudflareContext } from '../app/lib/context'
import { action, loader } from '../app/routes/connect'
import { APPROVAL, type ConnectCms, connectCms, EMAIL, USER_ID } from './connect-cms'

const SECRET = 'an-mcp-consent-request-secret-shared-with-mcp'

const OTHER_SECRET = 'a-different-secret-of-the-very-same-length!!!'

const WEB = await newGrantKeypair()

const TXN = 'txn-abc'

const REDIRECT_HOST = 'https://claude.ai'

const CLIENT_ID = 'client-1'

const A_SECOND = 1000

const SESSION = { Cookie: '__Host-payload-token=a-session-token' }

const envOf = (secret: string, cms: ConnectCms = connectCms()): Env =>
  ({
    MCP_CONSENT_REQUEST_SECRET: secret,
    MCP_GRANT_SIGNING_KEY: WEB.signingKey,
    SIGNUP_SECRET: 'front-door-secret',
    CMS: cms,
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

type Answered = Awaited<ReturnType<typeof action>>

const load = (env: Env, ask: string | null): Promise<Asked> =>
  loader({
    context: contextOf(env),
    params: {},
    request: new Request(urlWith(ask), { headers: SESSION }),
  } as never) as Promise<Asked>

const submitAt = (
  env: Env,
  url: string,
  intent: string,
  currentPassword?: string,
): Promise<Answered> => {
  const form = new FormData()
  form.set('intent', intent)
  if (currentPassword !== undefined) {
    form.set('currentPassword', currentPassword)
  }
  return action({
    context: contextOf(env),
    params: {},
    request: new Request(url, { body: form, headers: SESSION, method: 'POST' }),
  } as never)
}

const submit = (
  env: Env,
  ask: string | null,
  intent: string,
  currentPassword?: string,
): Promise<Answered> => submitAt(env, urlWith(ask), intent, currentPassword)

const redirectedBy = async (answer: Promise<unknown>): Promise<string | null> => {
  try {
    await answer
    return null
  } catch (thrown) {
    return (thrown as Response).headers.get('Location')
  }
}

const continueTo = (answered: Answered): string => {
  if (answered.outcome === 'refused' || answered.continueTo === null) {
    throw new Error(`the action answered ${JSON.stringify(answered)}`)
  }
  return answered.continueTo
}

const grantIn = (answered: Answered): string =>
  new URL(continueTo(answered)).searchParams.get('grant') ?? ''

const declineIn = (answered: Answered): string =>
  new URL(continueTo(answered)).searchParams.get('declined') ?? ''

describe('the /connect loader', () => {
  it('reads the client, the destination and the scope out of the signed request', async () => {
    const asked = await load(envOf(SECRET), await askFor('read-write'))

    expect(asked.asking).toEqual({
      clientName: 'Claude',
      redirectHost: REDIRECT_HOST,
      scope: 'read-write',
      passwordRequired: false,
      replacesConnection: false,
    })
    expect(asked.email).toBe(EMAIL)
  })

  it('asks the CMS about this client, and says when approving replaces its connection', async () => {
    const cms = connectCms({ heldClient: CLIENT_ID })
    const asked = await load(envOf(SECRET, cms), await askFor('read'))

    expect(cms.askedClients).toEqual([CLIENT_ID])
    expect(asked.asking?.replacesConnection).toBe(true)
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
    expect(await redirectedBy(submit(envOf(SECRET), sealed, 'approve-read'))).toBe('/connect')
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
      { approval: APPROVAL, clientId: CLIENT_ID, scope: 'read', txn: TXN, userId: USER_ID },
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
  it('ends on a page that says so and carries a grant the MCP server can open', async () => {
    const answered = await submit(envOf(SECRET), await askFor('read-write'), 'approve-read-write')

    expect(answered).toMatchObject({
      outcome: 'approved',
      host: REDIRECT_HOST,
      scope: 'read-write',
    })
    expect(continueTo(answered).startsWith(`${MCP_ORIGIN}/callback?grant=`)).toBe(true)
    await expect(openConsentGrant(grantIn(answered), WEB.publicKey, new Date())).resolves.toEqual({
      approval: APPROVAL,
      clientId: CLIENT_ID,
      scope: 'read-write',
      txn: TXN,
      userId: USER_ID,
    })
  })

  it('lets the member narrow a read-write request to reading', async () => {
    const answered = await submit(envOf(SECRET), await askFor('read-write'), 'approve-read')
    const opened = await openConsentGrant(grantIn(answered), WEB.publicKey, new Date())

    expect(answered).toMatchObject({ outcome: 'approved', scope: 'read' })
    expect(opened?.scope).toBe('read')
  })

  it('never widens a read request, whichever button was pressed', async () => {
    const answered = await submit(envOf(SECRET), await askFor('read'), 'approve-read-write')
    const opened = await openConsentGrant(grantIn(answered), WEB.publicKey, new Date())

    expect(opened?.scope).toBe('read')
  })

  it('grants the scope and client that were signed, never ones named on the way in', async () => {
    const ask = await askFor('read')
    const at = `${urlWith(ask)}&scope=read-write&clientId=impostor`
    const opened = await openConsentGrant(
      grantIn(await submitAt(envOf(SECRET), at, 'approve-read-write')),
      WEB.publicKey,
      new Date(),
    )

    expect(opened?.scope).toBe('read')
    expect(opened?.clientId).toBe(CLIENT_ID)
  })

  it('asks the CMS to approve this one request from this sign-in', async () => {
    const cms = connectCms()
    await submit(envOf(SECRET, cms), await askFor('read'), 'approve-read', 'typed')

    expect(cms.approvals).toEqual([{ txn: TXN, currentPassword: 'typed' }])
  })

  it('seals a grant that lapses long before the request did', async () => {
    const answered = await submit(envOf(SECRET), await askFor('read'), 'approve-read')
    const later = new Date(Date.now() + (CONSENT_GRANT_TTL_SECONDS + 1) * A_SECOND)

    expect(CONSENT_GRANT_TTL_SECONDS).toBeLessThan(CONSENT_REQUEST_TTL_SECONDS)
    await expect(openConsentGrant(grantIn(answered), WEB.publicKey, later)).resolves.toBeNull()
  })

  it('refuses to grant anything for a request it cannot verify', async () => {
    const ask = await askFor('read', 0, OTHER_SECRET)

    expect(await redirectedBy(submit(envOf(SECRET), ask, 'approve-read'))).toBe('/connect')
  })

  it('refuses to grant anything once the request has lapsed', async () => {
    const stale = await askFor('read', CONSENT_REQUEST_TTL_SECONDS + 1)

    expect(await redirectedBy(submit(envOf(SECRET), stale, 'approve-read'))).toBe('/connect')
  })
})

describe('a sign-in old enough to need the password', () => {
  const refusingPassword = (): Response =>
    Response.json(
      { code: 'INVALID_CURRENT_PASSWORD', errors: [{ message: 'no' }] },
      { status: 400 },
    )

  it('says so before anything is pressed', async () => {
    const env = envOf(SECRET, connectCms({ passwordRequired: true }))

    expect((await load(env, await askFor('read'))).asking?.passwordRequired).toBe(true)
  })

  it('asks for the password when none was typed, and seals nothing', async () => {
    const env = envOf(SECRET, connectCms({ approve: refusingPassword }))

    expect(await submit(env, await askFor('read'), 'approve-read')).toEqual({
      outcome: 'refused',
      field: PASSWORD_NEEDED,
      message: null,
    })
  })

  it('says the password was wrong when one was typed', async () => {
    const env = envOf(SECRET, connectCms({ approve: refusingPassword }))

    expect(await submit(env, await askFor('read'), 'approve-read', 'wrong')).toMatchObject({
      outcome: 'refused',
      field: WRONG_PASSWORD,
    })
  })

  it('passes the shared limiter refusal through unchanged', async () => {
    const limited = 'Too many password attempts. Wait a minute and try again.'
    const env = envOf(
      SECRET,
      connectCms({
        approve: () => Response.json({ errors: [{ message: limited }] }, { status: 429 }),
      }),
    )

    expect(await submit(env, await askFor('read'), 'approve-read', 'x')).toEqual({
      outcome: 'refused',
      field: null,
      message: limited,
    })
  })

  it('shows a generic refusal when the CMS cannot answer', async () => {
    const env = envOf(SECRET, connectCms({ approve: () => new Response(null, { status: 503 }) }))

    expect(await submit(env, await askFor('read'), 'approve-read')).toMatchObject({
      outcome: 'refused',
      message: CONNECT_UNAVAILABLE,
    })
  })

  it('assumes the password is needed when the CMS gives no clear answer', async () => {
    const env = envOf(SECRET, {
      approvals: [],
      askedClients: [],
      fetch: (url) =>
        Promise.resolve(
          new URL(url).pathname === '/api/api-keys/approval'
            ? new Response('nope', { status: 500 })
            : Response.json({
                user: { id: USER_ID, email: EMAIL, role: 'member', status: 'active' },
              }),
        ),
    })

    expect((await load(env, await askFor('read'))).asking?.passwordRequired).toBe(true)
  })
})

describe('declining on /connect', () => {
  it('sends the decline back to the MCP server for this transaction, and seals no grant', async () => {
    const cms = connectCms()
    const answered = await submit(envOf(SECRET, cms), await askFor('read-write'), 'decline')

    expect(answered.outcome).toBe('declined')
    expect(continueTo(answered).startsWith(`${MCP_ORIGIN}/callback?declined=`)).toBe(true)
    await expect(openConsentDecline(declineIn(answered), SECRET, new Date())).resolves.toEqual({
      clientId: CLIENT_ID,
      txn: TXN,
    })
    expect(continueTo(answered)).not.toContain('grant=')
    expect(cms.approvals).toEqual([])
  })

  it('never asks for the password', async () => {
    const cms = connectCms({ passwordRequired: true })
    const answered = await submit(envOf(SECRET, cms), await askFor('read'), 'decline')

    expect(answered.outcome).toBe('declined')
    expect(cms.approvals).toEqual([])
  })

  it('treats any answer that is not approval as a decline', async () => {
    expect((await submit(envOf(SECRET), await askFor('read'), '')).outcome).toBe('declined')
  })

  it('still ends on the declined page when the request cannot be verified', async () => {
    expect(await submit(envOf(SECRET), await askFor('read', 0, OTHER_SECRET), 'decline')).toEqual({
      outcome: 'declined',
      continueTo: null,
    })
  })
})

describe('arriving on /connect straight from sign-up', () => {
  it('still names the client and its destination, and approves nothing by arriving', async () => {
    const cms = connectCms()
    const asked = await load(envOf(SECRET, cms), await askFor('read-write'))

    expect(asked.asking).toMatchObject({ clientName: 'Claude', redirectHost: REDIRECT_HOST })
    expect(cms.approvals).toEqual([])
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
  it('refuses before it ever asks the CMS or tries to sign', async () => {
    const cms = connectCms()
    const answer = submit(envOf('', cms), await askFor('read'), 'approve-read')

    expect(await redirectedBy(answer)).toBe('/connect')
    expect(cms.approvals).toEqual([])
  })
})
