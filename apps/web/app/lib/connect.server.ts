import { type ConsentRequest, MCP_ORIGIN, openConsentRequest } from '@portfolio/shared'
import { sealConsentGrant } from '@portfolio/shared/consent-signing'

const ASK_PARAM = 'ask'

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

export async function approvalUrl(
  env: Env,
  ask: ConsentRequest,
  userId: number,
  now: Date,
): Promise<string | null> {
  try {
    const sealed = await sealConsentGrant(
      { clientId: ask.clientId, scope: ask.scope, txn: ask.txn, userId },
      env.MCP_GRANT_SIGNING_KEY ?? '',
      now,
    )
    return `${MCP_ORIGIN}/callback?grant=${encodeURIComponent(sealed)}`
  } catch {
    return null
  }
}
