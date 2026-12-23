import { openConsentGrant, sealConsentRequest } from '@portfolio/shared'
import { newGrantKeypair } from '@portfolio/shared/consent-signing'
import { RouterContextProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { CONNECT_UNAVAILABLE } from '../app/lib/connect'
import { cloudflareContext } from '../app/lib/context'
import { action } from '../app/routes/connect'
import { APPROVAL, connectCms, USER_ID } from './connect-cms'

const REQUEST_SECRET = 'an-mcp-consent-request-secret-shared-with-mcp'

const WEB = await newGrantKeypair()

const IMPOSTOR = await newGrantKeypair()

const TXN = 'txn-abc'

const CLIENT_ID = 'client-1'

const SESSION = { Cookie: '__Host-payload-token=a-session-token' }

const envOf = (signingKey: string): Env =>
  ({
    MCP_CONSENT_REQUEST_SECRET: REQUEST_SECRET,
    MCP_GRANT_SIGNING_KEY: signingKey,
    SIGNUP_SECRET: 'front-door-secret',
    CMS: connectCms(),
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

type Answered = Awaited<ReturnType<typeof action>>

const approve = async (env: Env): Promise<Answered> => {
  const form = new FormData()
  form.set('intent', 'approve-read')
  const url = `https://portofoliu.app/connect?ask=${encodeURIComponent(await askFor())}`
  return await action({
    context: contextOf(env),
    params: {},
    request: new Request(url, { body: form, headers: SESSION, method: 'POST' }),
  } as never)
}

const grantIn = (answered: Answered): string =>
  answered.outcome === 'approved'
    ? (new URL(answered.continueTo).searchParams.get('grant') ?? '')
    : ''

describe('the private key that signs a consent grant', () => {
  it('produces a grant no other keypair can vouch for', async () => {
    const response = await approve(envOf(WEB.signingKey))

    await expect(openConsentGrant(grantIn(response), WEB.publicKey, new Date())).resolves.toEqual({
      approval: APPROVAL,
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

      expect(response).toEqual({ outcome: 'refused', field: null, message: CONNECT_UNAVAILABLE })
    }
  })

  it('is never echoed into the address it hands back', async () => {
    const response = await approve(envOf(WEB.signingKey))
    expect(response).toMatchObject({ outcome: 'approved', continueTo: expect.any(String) })
    const location = response.outcome === 'approved' ? response.continueTo : ''

    expect(location).not.toContain(WEB.signingKey)
    expect(decodeURIComponent(location)).not.toContain(WEB.signingKey)
  })
})
