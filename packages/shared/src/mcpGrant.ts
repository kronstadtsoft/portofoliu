import { isApiKeyScope } from './apiKeys'
import {
  bodyOf,
  type Claims,
  CONSENT_DECLINE_KIND,
  CONSENT_GRANT_KIND,
  CONSENT_GRANT_TTL_SECONDS,
  CONSENT_REQUEST_KIND,
  CONSENT_REQUEST_TTL_SECONDS,
  type ConsentDecline,
  type ConsentGrant,
  type ConsentKind,
  type ConsentRequest,
  claimsOf,
  GRANT_ALGORITHM,
  grantVerifyingKey,
  NO_REQUEST_SECRET,
  SESSION_APPROVAL_KIND,
  type SessionApproval,
  signedHalves,
  utf8,
} from './mcpGrantFormat'
import { base64url, hexDigestsMatch, hexOf } from './secrets'

const TRANSACTION_BYTES = 24

const HEX = 16

const HEX_DIGITS = 2

const LOWER_HEX = /^[0-9a-f]*$/u

const ED25519_SIGNATURE_BYTES = 64

const requestKey = (secret: string): Promise<CryptoKey> => {
  if (secret === '') {
    throw new Error(NO_REQUEST_SECRET)
  }
  return crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ])
}

const requestSignature = async (body: string, secret: string): Promise<string> =>
  hexOf(await crypto.subtle.sign('HMAC', await requestKey(secret), utf8(body)))

const bytesOfHex = (hex: string): Uint8Array<ArrayBuffer> | null => {
  if (hex.length % HEX_DIGITS !== 0 || !LOWER_HEX.test(hex)) {
    return null
  }
  const bytes = new Uint8Array(hex.length / HEX_DIGITS)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * HEX_DIGITS, (index + 1) * HEX_DIGITS), HEX)
  }
  return bytes
}

const grantSignatureHolds = async (
  body: string,
  signature: string,
  publicKey: string,
): Promise<boolean> => {
  const presented = bytesOfHex(signature)
  if (presented === null || presented.length !== ED25519_SIGNATURE_BYTES) {
    return false
  }
  const key = await grantVerifyingKey(publicKey)
  if (key === null) {
    return false
  }
  try {
    return await crypto.subtle.verify(GRANT_ALGORITHM, key, presented, utf8(body))
  } catch {
    return false
  }
}

const named = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null

const newTransactionId = (): string =>
  base64url(crypto.getRandomValues(new Uint8Array(TRANSACTION_BYTES)))

const sealed = async (
  kind: ConsentKind,
  claims: Claims,
  ttlSeconds: number,
  secret: string,
  now: Date,
): Promise<string> => {
  const body = bodyOf(kind, claims, ttlSeconds, now)
  return `${body}.${await requestSignature(body, secret)}`
}

const opened = async (
  token: string,
  kind: ConsentKind,
  secret: string,
  now: Date,
): Promise<Claims | null> => {
  const halves = signedHalves(token)
  if (halves === null || secret === '') {
    return null
  }
  const [body, signature] = halves
  if (!hexDigestsMatch(signature, await requestSignature(body, secret))) {
    return null
  }
  return claimsOf(body, kind, now)
}

const sealConsentRequest = (ask: ConsentRequest, secret: string, now: Date): Promise<string> =>
  sealed(
    CONSENT_REQUEST_KIND,
    {
      clientId: ask.clientId,
      clientName: ask.clientName,
      redirectHost: ask.redirectHost,
      scope: ask.scope,
      txn: ask.txn,
    },
    CONSENT_REQUEST_TTL_SECONDS,
    secret,
    now,
  )

const openConsentRequest = async (
  token: string,
  secret: string,
  now: Date,
): Promise<ConsentRequest | null> => {
  const claims = await opened(token, CONSENT_REQUEST_KIND, secret, now)
  if (claims === null) {
    return null
  }
  const { clientName, scope, txn } = claims
  const clientId = named(claims['clientId'])
  const redirectHost = named(claims['redirectHost'])
  if (clientId === null || redirectHost === null || typeof clientName !== 'string') {
    return null
  }
  if (typeof txn !== 'string' || !isApiKeyScope(scope)) {
    return null
  }
  return { clientId, clientName, redirectHost, scope, txn }
}

const sealConsentDecline = (decline: ConsentDecline, secret: string, now: Date): Promise<string> =>
  sealed(
    CONSENT_DECLINE_KIND,
    { clientId: decline.clientId, txn: decline.txn },
    CONSENT_REQUEST_TTL_SECONDS,
    secret,
    now,
  )

const openConsentDecline = async (
  token: string,
  secret: string,
  now: Date,
): Promise<ConsentDecline | null> => {
  const claims = await opened(token, CONSENT_DECLINE_KIND, secret, now)
  const clientId = named(claims?.['clientId'])
  const txn = named(claims?.['txn'])
  return clientId === null || txn === null ? null : { clientId, txn }
}

const isAccountId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value)

const sealSessionApproval = (
  approval: SessionApproval,
  secret: string,
  now: Date,
): Promise<string> =>
  sealed(
    SESSION_APPROVAL_KIND,
    { sid: approval.sid, txn: approval.txn, userId: approval.userId },
    CONSENT_GRANT_TTL_SECONDS,
    secret,
    now,
  )

const openSessionApproval = async (
  token: string,
  secret: string,
  now: Date,
): Promise<SessionApproval | null> => {
  const claims = await opened(token, SESSION_APPROVAL_KIND, secret, now)
  const sid = named(claims?.['sid'])
  const txn = named(claims?.['txn'])
  const userId = claims?.['userId']
  return sid === null || txn === null || !isAccountId(userId) ? null : { sid, txn, userId }
}

const openConsentGrant = async (
  token: string,
  publicKey: string,
  now: Date,
): Promise<ConsentGrant | null> => {
  const halves = signedHalves(token)
  if (halves === null || publicKey === '') {
    return null
  }
  const [body, signature] = halves
  if (!(await grantSignatureHolds(body, signature, publicKey))) {
    return null
  }
  const claims = claimsOf(body, CONSENT_GRANT_KIND, now)
  if (claims === null) {
    return null
  }
  const { scope, txn, userId } = claims
  const clientId = named(claims['clientId'])
  const approval = named(claims['approval'])
  if (clientId === null || approval === null || typeof txn !== 'string' || !isApiKeyScope(scope)) {
    return null
  }
  if (!isAccountId(userId)) {
    return null
  }
  return { approval, clientId, scope, txn, userId }
}

export type {
  ConsentDecline,
  ConsentGrant,
  ConsentRequest,
  SessionApproval,
} from './mcpGrantFormat'
export {
  CONSENT_GRANT_TTL_SECONDS,
  CONSENT_REQUEST_TTL_SECONDS,
  PASSWORD_FREE_CONSENT_SECONDS,
} from './mcpGrantFormat'
export {
  newTransactionId,
  openConsentDecline,
  openConsentGrant,
  openConsentRequest,
  openSessionApproval,
  sealConsentDecline,
  sealConsentRequest,
  sealSessionApproval,
}
