import { base64url } from '@portfolio/shared'

export const KID = 'test-kid-1'

export interface OidcSigner {
  readonly jwks: { readonly keys: readonly JsonWebKey[] }
  readonly sign: (
    claims: Record<string, unknown>,
    header?: Record<string, unknown>,
  ) => Promise<string>
}

const part = (value: unknown): string => base64url(new TextEncoder().encode(JSON.stringify(value)))

/** An identity provider's signing key: signs ID tokens and publishes the matching key set. */
export async function oidcSigner(kid = KID): Promise<OidcSigner> {
  const pair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  const exported = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey
  return {
    jwks: { keys: [{ ...exported, kid, alg: 'RS256', use: 'sig' } as JsonWebKey] },
    sign: async (claims, header = { alg: 'RS256', kid }) => {
      const signed = `${part(header)}.${part(claims)}`
      const signature = await crypto.subtle.sign(
        'RSASSA-PKCS1-v1_5',
        pair.privateKey,
        new TextEncoder().encode(signed),
      )
      return `${signed}.${base64url(new Uint8Array(signature))}`
    },
  }
}

/** The token with other claims in the middle and the signature it had before. */
export function withClaims(token: string, claims: Record<string, unknown>): string {
  const [header, , signature] = token.split('.')
  return `${header}.${part(claims)}.${signature}`
}

/** An Apple developer key: the PEM the worker is configured with, and the half Apple holds. */
export async function appleKey(): Promise<{ pem: string; publicKey: CryptoKey }> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  const pkcs8 = new Uint8Array(
    (await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer,
  )
  const body = btoa(String.fromCharCode(...pkcs8))
  return {
    pem: `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`,
    publicKey: pair.publicKey,
  }
}
