import {
  bodyOf,
  CONSENT_GRANT_KIND,
  CONSENT_GRANT_TTL_SECONDS,
  type ConsentGrant,
  GRANT_ALGORITHM,
  grantSigningKey,
  utf8,
} from './mcpGrantFormat'
import { base64Of, hexOf } from './secrets'

interface GrantKeypair {
  readonly publicKey: string
  readonly signingKey: string
}

const exported = async (format: 'pkcs8' | 'spki', key: CryptoKey): Promise<string> =>
  base64Of(new Uint8Array((await crypto.subtle.exportKey(format, key)) as ArrayBuffer))

const newGrantKeypair = async (): Promise<GrantKeypair> => {
  const pair = (await crypto.subtle.generateKey({ name: GRANT_ALGORITHM }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  const [signingKey, publicKey] = await Promise.all([
    exported('pkcs8', pair.privateKey),
    exported('spki', pair.publicKey),
  ])
  return { publicKey, signingKey }
}

const sealConsentGrant = async (
  grant: ConsentGrant,
  signingKey: string,
  now: Date,
): Promise<string> => {
  const body = bodyOf(
    CONSENT_GRANT_KIND,
    {
      approval: grant.approval,
      clientId: grant.clientId,
      scope: grant.scope,
      txn: grant.txn,
      userId: grant.userId,
    },
    CONSENT_GRANT_TTL_SECONDS,
    now,
  )
  const key = await grantSigningKey(signingKey)
  return `${body}.${hexOf(await crypto.subtle.sign(GRANT_ALGORITHM, key, utf8(body)))}`
}

export type { GrantKeypair }
export { newGrantKeypair, sealConsentGrant }
