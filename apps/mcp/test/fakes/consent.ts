import type { AuthRequest, ClientInfo } from '@cloudflare/workers-oauth-provider'
import { type ConsentRequest, MCP_ORIGIN, openConsentRequest } from '@portfolio/shared'
import { newGrantKeypair } from '@portfolio/shared/consent-signing'
import { consentHandler, transactionKey } from '../../src/authorize'
import {
  authRequest,
  type FakeKv,
  type FakeProvider,
  fakeClient,
  fakeKv,
  fakeProvider,
} from './bindings'
import { type FakeCms, fakeCms } from './cms'

const REQUEST_SECRET = 'consent-request-secret-not-a-real-one'

const WEB_KEYS = await newGrantKeypair()

const IMPOSTOR_KEYS = await newGrantKeypair()

const GRANT_SIGNING_KEY = WEB_KEYS.signingKey

const GRANT_PUBLIC_KEY = WEB_KEYS.publicKey

const IMPOSTOR_SIGNING_KEY = IMPOSTOR_KEYS.signingKey

const MCP_FRONT_DOOR_SECRET = 'mcp-front-door-secret-not-a-real-one'

const CLIENT_ID = 'client-1'

// The CMS seals and opens this; the MCP worker only carries it inside the grant.
const APPROVAL = 'an-approval-only-the-cms-can-open'

interface Staging {
  readonly asked?: Partial<AuthRequest>
  readonly client?: ClientInfo | null
  readonly cms?: FakeCms
  readonly publicKey?: string
  readonly requestSecret?: string
  readonly spent?: string
}

interface Staged {
  readonly env: Env
  readonly kv: FakeKv
  readonly provider: FakeProvider
  readonly cms: FakeCms
}

const consentEnv = ({
  asked = {},
  client = fakeClient(),
  cms = fakeCms(() => ({})),
  publicKey = GRANT_PUBLIC_KEY,
  requestSecret = REQUEST_SECRET,
  spent,
}: Staging = {}): Staged => {
  const kv = fakeKv()
  const provider = fakeProvider(authRequest(asked), client)

  if (spent !== undefined) {
    kv.store.set(transactionKey(spent), JSON.stringify(authRequest(asked)))
  }

  const env = {
    OAUTH_KV: kv.kv,
    OAUTH_PROVIDER: provider.helpers,
    CMS: cms.fetcher,
    MCP_FRONT_DOOR_SECRET,
    MCP_CONSENT_REQUEST_SECRET: requestSecret,
    MCP_GRANT_PUBLIC_KEY: publicKey,
  } as unknown as Env

  return { env, kv, provider, cms }
}

const at = (env: Env, path: string): Promise<Response> =>
  consentHandler.fetch(new Request(`${MCP_ORIGIN}${path}`), env)

const authorize = (env: Env): Promise<Response> => at(env, `/authorize?client_id=${CLIENT_ID}`)

const callback = (env: Env, grant: string): Promise<Response> =>
  at(env, `/callback?grant=${encodeURIComponent(grant)}`)

const declineAt = (env: Env, declined: string): Promise<Response> =>
  at(env, `/callback?declined=${encodeURIComponent(declined)}`)

const askIn = (response: Response): string =>
  new URL(response.headers.get('location') ?? '').searchParams.get('ask') ?? ''

const askedBy = async (env: Env): Promise<ConsentRequest | null> =>
  openConsentRequest(askIn(await authorize(env)), REQUEST_SECRET, new Date())

const txnOf = (kv: FakeKv): string =>
  ([...kv.store.keys()][0] ?? '').slice(transactionKey('').length)

export {
  APPROVAL,
  askedBy,
  at,
  authorize,
  CLIENT_ID,
  callback,
  consentEnv,
  declineAt,
  GRANT_PUBLIC_KEY,
  GRANT_SIGNING_KEY,
  IMPOSTOR_SIGNING_KEY,
  MCP_FRONT_DOOR_SECRET,
  REQUEST_SECRET,
  txnOf,
}
