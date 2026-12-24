import {
  type ApiKeyScope,
  type ConsentRequest,
  MCP_ORIGIN,
  openConsentRequest,
  REAUTH_REQUIRED_CODE,
  sealConsentDecline,
} from '@portfolio/shared'
import { sealConsentGrant } from '@portfolio/shared/consent-signing'
import type { CmsReader } from './cms-read.server'
import { CONNECT_UNAVAILABLE, PASSWORD_NEEDED, SIGN_IN_AGAIN_NOTE, WRONG_PASSWORD } from './connect'

const ASK_PARAM = 'ask'

const APPROVAL_PATH = '/api/api-keys/approval'

const PASSWORD_REFUSAL_CODE = 'INVALID_CURRENT_PASSWORD'

const BAD_REQUEST = 400

const TOO_MANY_REQUESTS = 429

function askToken(url: URL): string {
  return url.searchParams.get(ASK_PARAM) ?? ''
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function validDestination(value: string): boolean {
  try {
    const destination = new URL(value)
    return (
      destination.origin === value &&
      (destination.protocol === 'https:' ||
        (destination.protocol === 'http:' && LOOPBACK_HOSTS.has(destination.hostname)))
    )
  } catch {
    return false
  }
}

export async function readConsentAsk(
  env: Env,
  url: URL,
  now: Date,
): Promise<ConsentRequest | null> {
  const ask = await openConsentRequest(askToken(url), env.MCP_CONSENT_REQUEST_SECRET ?? '', now)
  return ask !== null && validDestination(ask.redirectHost) ? ask : null
}

// Never wider than asked: a member may narrow a read-write request to read, not the reverse.
export function approvedScope(asked: ApiKeyScope, chosen: ApiKeyScope): ApiKeyScope {
  return asked === 'read-write' && chosen === 'read-write' ? 'read-write' : 'read'
}

export interface ApprovalNeeds {
  readonly passwordRequired: boolean
  readonly replacesConnection: boolean
}

/** What approving from this sign-in involves, for the screen; the CMS decides either way. */
export async function approvalNeeds(
  cms: CmsReader,
  clientId: string,
  hasPassword = true,
): Promise<ApprovalNeeds> {
  // A password field asked for in vain costs nothing. Without a password the screen would hide the
  // approval instead, so there it stays, and the CMS answers when it is pressed.
  const unknown = { passwordRequired: hasPassword, replacesConnection: false }
  try {
    const response = await cms.fetch(
      `${APPROVAL_PATH}?${new URLSearchParams({ client: clientId })}`,
    )
    if (!response.ok) {
      return unknown
    }
    const body = (await response.json()) as Record<string, unknown>
    return {
      passwordRequired: body['passwordRequired'] !== false,
      replacesConnection: body['replacesConnection'] === true,
    }
  } catch {
    return unknown
  }
}

export type ApprovalOutcome =
  | { readonly ok: true; readonly approval: string }
  | { readonly ok: false; readonly field: string | null; readonly message: string | null }

async function refusalOf(response: Response, typed: boolean): Promise<ApprovalOutcome> {
  const body = (await response.json().catch(() => null)) as {
    code?: unknown
    errors?: { message?: unknown }[]
  } | null
  if (response.status === BAD_REQUEST && body?.code === PASSWORD_REFUSAL_CODE) {
    return { ok: false, field: typed ? WRONG_PASSWORD : PASSWORD_NEEDED, message: null }
  }
  if (response.status === BAD_REQUEST && body?.code === REAUTH_REQUIRED_CODE) {
    return { ok: false, field: null, message: SIGN_IN_AGAIN_NOTE }
  }
  const said = body?.errors?.[0]?.message
  return {
    ok: false,
    field: null,
    message:
      response.status === TOO_MANY_REQUESTS && typeof said === 'string'
        ? said
        : CONNECT_UNAVAILABLE,
  }
}

/** The CMS's own word that this sign-in may approve this one request. */
export async function sessionApproval(
  cms: CmsReader,
  ask: ConsentRequest,
  currentPassword: string,
): Promise<ApprovalOutcome> {
  const response = await cms.fetch(APPROVAL_PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txn: ask.txn, currentPassword }),
  })
  if (!response.ok) {
    return refusalOf(response, currentPassword !== '')
  }
  const { approval } = (await response.json()) as { approval?: unknown }
  return typeof approval === 'string' && approval !== ''
    ? { ok: true, approval }
    : { ok: false, field: null, message: CONNECT_UNAVAILABLE }
}

export async function approvalUrl(
  env: Env,
  grant: { ask: ConsentRequest; scope: ApiKeyScope; userId: number; approval: string },
  now: Date,
): Promise<string | null> {
  try {
    const sealed = await sealConsentGrant(
      {
        approval: grant.approval,
        clientId: grant.ask.clientId,
        scope: grant.scope,
        txn: grant.ask.txn,
        userId: grant.userId,
      },
      env.MCP_GRANT_SIGNING_KEY ?? '',
      now,
    )
    return `${MCP_ORIGIN}/callback?grant=${encodeURIComponent(sealed)}`
  } catch {
    return null
  }
}

export async function declineUrl(env: Env, ask: ConsentRequest, now: Date): Promise<string | null> {
  try {
    const sealed = await sealConsentDecline(
      { clientId: ask.clientId, txn: ask.txn },
      env.MCP_CONSENT_REQUEST_SECRET ?? '',
      now,
    )
    return `${MCP_ORIGIN}/callback?declined=${encodeURIComponent(sealed)}`
  } catch {
    return null
  }
}
