import {
  AuthorizationError,
  type AuthRequest,
  CimdFetchError,
} from '@cloudflare/workers-oauth-provider'
import {
  type ApiKeyScope,
  CONSENT_REQUEST_TTL_SECONDS,
  isApiKeyScope,
  MAX_API_KEY_LABEL,
  MCP_ORIGIN,
  MCP_URL,
  newTransactionId,
  openConsentDecline,
  openConsentGrant,
  sealConsentRequest,
  versionResponse,
  WEB_ORIGIN,
} from '@portfolio/shared'
import { CmsError, type GrantedKey, grantKey } from './cms'
import { log } from './log'
import { validateRedirectUri } from './redirectUri'
import { requireSecret } from './secrets'

const OK = 200

const FOUND = 302

const BAD_REQUEST = 400

const FORBIDDEN = 403

const NOT_FOUND = 404

const CONFLICT = 409

const SERVER_ERROR = 500

const TRANSACTION_PREFIX = 'mcp-txn:'

const MAX_CLIENT_NAME = 60

const UNPRINTABLE = /[\p{Cc}\p{Cf}]/gu

const WHITESPACE_RUN = /\s+/gu

const INVALID_REDIRECT_URI =
  'This client asked to be sent back to an unsupported callback address. Portofoliu only accepts ' +
  'HTTPS domains or loopback HTTP addresses.'

const REFUSED_GRANT =
  'This approval is not valid any more. It may have expired, or it may already have been ' +
  'used. Remember, an approval works exactly once. Start the connection again from your MCP client.'

const NO_CONSENT = 'No approval was presented. Start the connection again from your MCP client.'

const UNREGISTERED = 'This client is not registered with Portofoliu.'

const UNREADABLE_CLIENT =
  'The metadata document this client names as its id could not be read, so Portofoliu cannot ' +
  'tell who is asking. Nothing was connected.'

const DECLINED = 'The member declined this connection.'

const NOWHERE = 'There is nothing at this address.'

const BROKEN =
  'Portofoliu could not complete this step. The fault has been logged and nothing was ' +
  'connected. Start the connection again from your MCP client.'

const ROOT_COPY = `Portofoliu MCP server

A private record of net worth and the research behind it, offered to an AI assistant as a
set of tools. Nothing here is public. Every tool answers for exactly one Portofoliu
account, and only after the person who owns that account has approved the connection in
their own signed-in session at ${WEB_ORIGIN}.

Point an MCP client at ${MCP_URL}. Sign in at ${WEB_ORIGIN} and check the requested
access before approving. Read access shows your records. Read-write access also allows
edits to ledger accounts, holdings, transactions, research, price alerts and allocation
targets, including permanent alert deletion. Revoke the connection in Settings.

No tool here moves money, places trades or provides financial advice.
`

const text = (body: string, status: number): Response =>
  new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })

const transactionKey = (txn: string): string => `${TRANSACTION_PREFIX}${txn}`

const labelFor = (clientName: string): string => clientName.slice(0, MAX_API_KEY_LABEL)

const scopeAsked = (scopes: readonly string[]): ApiKeyScope => {
  const wanted = scopes.filter(isApiKeyScope)

  return wanted.includes('read-write') ? 'read-write' : 'read'
}

const cleanName = (raw: string): string =>
  raw
    .replaceAll(UNPRINTABLE, ' ')
    .replaceAll(WHITESPACE_RUN, ' ')
    .trim()
    .slice(0, MAX_CLIENT_NAME)
    .trim()

const nameOf = (clientName: string | undefined, clientId: string): string => {
  const named = cleanName(clientName ?? '')

  return named === '' ? clientId : named
}

const hostOf = (redirectUri: string): string => {
  const checked = validateRedirectUri(redirectUri)

  return checked.ok ? checked.origin : ''
}

const storedRequest = (raw: string | null): AuthRequest | null => {
  if (raw === null) {
    return null
  }

  try {
    return JSON.parse(raw) as AuthRequest
  } catch {
    return null
  }
}

// The provider only supplies a redirect after validating both the client and its callback.
const authorizationFailure = (error: AuthorizationError): Response => {
  if (!error.redirectUri) {
    return text(error.description, BAD_REQUEST)
  }

  const checked = validateRedirectUri(error.redirectUri)

  if (!checked.ok) {
    return text(error.description, BAD_REQUEST)
  }

  const redirect = new URL(checked.url.toString())
  redirect.searchParams.set('error', error.code)
  redirect.searchParams.set('error_description', error.description)
  if (error.state) {
    redirect.searchParams.set('state', error.state)
  }
  if (error.issuer) {
    redirect.searchParams.set('iss', error.issuer)
  }

  return Response.redirect(redirect.toString(), FOUND)
}

const handleAuthorize = async (request: Request, env: Env): Promise<Response> => {
  const asked = await env.OAUTH_PROVIDER.parseAuthRequest(request)
  const client = await env.OAUTH_PROVIDER.lookupClient(asked.clientId)

  if (client === null) {
    return text(UNREGISTERED, BAD_REQUEST)
  }

  const redirectHost = hostOf(asked.redirectUri)

  if (redirectHost === '') {
    return text(INVALID_REDIRECT_URI, BAD_REQUEST)
  }

  if (
    !asked.codeChallenge ||
    asked.codeChallenge.trim() === '' ||
    asked.codeChallengeMethod !== 'S256'
  ) {
    throw new AuthorizationError('invalid_request', {
      description: 'PKCE with S256 code_challenge is required.',
      redirectUri: asked.redirectUri,
      state: asked.state,
      issuer: MCP_ORIGIN,
    })
  }

  const txn = newTransactionId()

  await env.OAUTH_KV.put(transactionKey(txn), JSON.stringify(asked), {
    expirationTtl: CONSENT_REQUEST_TTL_SECONDS,
  })

  const ask = await sealConsentRequest(
    {
      clientId: asked.clientId,
      clientName: nameOf(client.clientName, client.clientId),
      redirectHost,
      scope: scopeAsked(asked.scope),
      txn,
    },
    requireSecret(env.MCP_CONSENT_REQUEST_SECRET, 'MCP_CONSENT_REQUEST_SECRET'),
    new Date(),
  )
  const consent = new URL('/connect', WEB_ORIGIN)

  consent.searchParams.set('ask', ask)

  return Response.redirect(consent.toString(), FOUND)
}

const consumeTransaction = async (env: Env, txn: string): Promise<AuthRequest | null> => {
  const key = transactionKey(txn)
  const raw = await env.OAUTH_KV.get(key)

  await env.OAUTH_KV.delete(key)

  return storedRequest(raw)
}

const mintFor = async (env: Env, sealed: string, label: string): Promise<GrantedKey | null> => {
  try {
    return await grantKey(
      env.CMS,
      requireSecret(env.MCP_FRONT_DOOR_SECRET, 'MCP_FRONT_DOOR_SECRET'),
      sealed,
      label,
    )
  } catch (error) {
    if (error instanceof CmsError && error.status === CONFLICT) {
      return null
    }

    throw error
  }
}

// RFC 6749 §4.1.2.1: a refusal goes back to the client, so it stops waiting for an answer.
const handleDecline = async (env: Env, sealed: string): Promise<Response> => {
  const declined = await openConsentDecline(
    sealed,
    requireSecret(env.MCP_CONSENT_REQUEST_SECRET, 'MCP_CONSENT_REQUEST_SECRET'),
    new Date(),
  )

  if (declined === null) {
    return text(REFUSED_GRANT, FORBIDDEN)
  }

  const asked = await consumeTransaction(env, declined.txn)

  if (asked === null || asked.clientId !== declined.clientId) {
    return text(REFUSED_GRANT, FORBIDDEN)
  }

  return authorizationFailure(
    new AuthorizationError('access_denied', {
      description: DECLINED,
      redirectUri: asked.redirectUri,
      state: asked.state,
      issuer: MCP_ORIGIN,
    }),
  )
}

const handleCallback = async (request: Request, env: Env): Promise<Response> => {
  const { searchParams } = new URL(request.url)
  const declined = searchParams.get('declined')

  if (declined !== null && declined !== '') {
    return handleDecline(env, declined)
  }

  const sealed = searchParams.get('grant')

  if (sealed === null || sealed === '') {
    return text(NO_CONSENT, BAD_REQUEST)
  }

  const approved = await openConsentGrant(
    sealed,
    requireSecret(env.MCP_GRANT_PUBLIC_KEY, 'MCP_GRANT_PUBLIC_KEY'),
    new Date(),
  )

  if (approved === null) {
    return text(REFUSED_GRANT, FORBIDDEN)
  }

  const asked = await consumeTransaction(env, approved.txn)

  if (
    asked === null ||
    asked.clientId !== approved.clientId ||
    (approved.scope === 'read-write' && scopeAsked(asked.scope) !== 'read-write')
  ) {
    return text(REFUSED_GRANT, FORBIDDEN)
  }

  const client = await env.OAUTH_PROVIDER.lookupClient(asked.clientId)
  const label = labelFor(nameOf(client?.clientName, asked.clientId))
  const minted = await mintFor(env, sealed, label)

  if (minted === null) {
    return text(REFUSED_GRANT, FORBIDDEN)
  }

  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
    request: asked,
    userId: String(approved.userId),
    metadata: { label, keyId: minted.keyId, connectedAt: new Date().toISOString() },
    scope: [approved.scope],
    props: { key: minted.key, keyId: minted.keyId, scope: approved.scope },
  })

  return Response.redirect(redirectTo, FOUND)
}

const route = (request: Request, env: Env): Promise<Response> => {
  const { pathname } = new URL(request.url)

  if (request.method === 'GET') {
    if (pathname === '/authorize') {
      return handleAuthorize(request, env)
    }

    if (pathname === '/callback') {
      return handleCallback(request, env)
    }

    if (pathname === '/') {
      return Promise.resolve(text(ROOT_COPY, OK))
    }

    if (pathname === '/version') {
      return Promise.resolve(versionResponse(env.DEPLOYED_COMMIT))
    }

    if (pathname === '/.well-known/openai-apps-challenge') {
      const challenge = env.OPENAI_APPS_CHALLENGE?.trim()

      if (challenge !== undefined && challenge !== '') {
        return Promise.resolve(
          new Response(challenge, {
            status: OK,
            headers: {
              'content-type': 'text/plain; charset=utf-8',
              'cache-control': 'no-store',
            },
          }),
        )
      }
    }
  }

  return Promise.resolve(text(NOWHERE, NOT_FOUND))
}

const consentHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await route(request, env)
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return authorizationFailure(error)
      }

      if (error instanceof CimdFetchError) {
        log('warn', 'a client metadata document could not be read', {
          clientId: error.metadataUrl,
          detail: error.detail,
        })

        return text(UNREADABLE_CLIENT, BAD_REQUEST)
      }

      log('error', 'the MCP consent handler failed', {
        path: new URL(request.url).pathname,
        err: error instanceof Error ? error.message : String(error),
      })

      return text(BROKEN, SERVER_ERROR)
    }
  },
}

export { consentHandler, transactionKey }
