import { openConsentGrant, sealConsentRequest } from '@portfolio/shared'
import { newGrantKeypair } from '@portfolio/shared/consent-signing'
import { RouterContextProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { cloudflareContext } from '../app/lib/context'
import { action } from '../app/routes/connect'

const REQUEST_SECRET = 'an-mcp-consent-request-secret-shared-with-mcp'

const WEB = await newGrantKeypair()

const IMPOSTOR = await newGrantKeypair()

const USER_ID = 7

const TXN = 'txn-abc'

const CLIENT_ID = 'client-1'

const BAD_REQUEST = 400

const SESSION = { Cookie: '__Host-payload-token=a-session-token' }

const envOf = (signingKey: string): Env =>
  ({
    MCP_CONSENT_REQUEST_SECRET: REQUEST_SECRET,
    MCP_GRANT_SIGNING_KEY: signingKey,
    SIGNUP_SECRET: 'front-door-secret',
    CMS: {
      fetch: () =>
        Promise.resolve(
          Response.json({
            user: {
              id: USER_ID,
              email: 'bob@example.invalid',
              role: 'member',
              status: 'active',
            },
          }),
        ),
    },
  }) as unknown as Env

const contextOf = (env: Env): RouterContextProvider => {
  const provider = new RouterContextProvider()
  provider.set(cloudflareContext, { env, ctx: {} as ExecutionContext })
  return provider
}

const askFor = (): Promise<string> =>
  sealConsentRequest(
    {
      clientId: CLIENT_ID,
      clientName: 'Claude',
      redirectHost: 'https://client.example',
      scope: 'read',
      txn: TXN,
    },
    REQUEST_SECRET,
    new Date(),
  )

const approve = async (env: Env): Promise<Response> => {
  const form = new FormData()
  form.set('intent', 'approve')
  const url = `https://portofoliu.app/connect?ask=${encodeURIComponent(await askFor())}`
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

const grantIn = (response: Response): string =>
  new URL(response.headers.get('Location') ?? '').searchParams.get('grant') ?? ''

describe('the private key that signs a consent grant', () => {
  it('produces a grant no other keypair can vouch for', async () => {
    const response = await approve(envOf(WEB.signingKey))

    await expect(openConsentGrant(grantIn(response), WEB.publicKey, new Date())).resolves.toEqual({
      clientId: CLIENT_ID,
      scope: 'read',
      txn: TXN,
      userId: USER_ID,
    })
    await expect(
      openConsentGrant(grantIn(response), IMPOSTOR.publicKey, new Date()),
    ).resolves.toBeNull()
  })

  it('refuses the approval outright rather than handing back an unsigned grant', async () => {
    for (const misconfigured of ['', 'not-base64-at-all!!', WEB.publicKey]) {
      const response = await approve(envOf(misconfigured))

      expect(response.headers.get('Location')).toBe('/connect')
      expect(response.status).not.toBe(BAD_REQUEST)
    }
  })

  it('is never echoed into the redirect it produces', async () => {
    const response = await approve(envOf(WEB.signingKey))
    const location = response.headers.get('Location') ?? ''

    expect(location).not.toContain(WEB.signingKey)
    expect(decodeURIComponent(location)).not.toContain(WEB.signingKey)
  })
})
