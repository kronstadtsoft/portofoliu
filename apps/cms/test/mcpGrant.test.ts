import {
  bytesFromBase64,
  CONSENT_GRANT_TTL_SECONDS,
  CONSENT_REQUEST_TTL_SECONDS,
  hexOf,
  newTransactionId,
  openConsentDecline,
  openConsentGrant,
  openConsentRequest,
  openSessionApproval,
  sealConsentDecline,
  sealConsentRequest,
  sealSessionApproval,
} from '@portfolio/shared'
import { newGrantKeypair, sealConsentGrant } from '@portfolio/shared/consent-signing'
import { describe, expect, it, vi } from 'vitest'

const SECRET = 'an-mcp-consent-request-secret-shared-by-two-workers'

const OTHER_SECRET = 'a-different-secret-of-the-very-same-length!!!!!!!!!'

const NOW = new Date('2026-08-07T10:00:00.000Z')

const WEB = await newGrantKeypair()

const IMPOSTOR = await newGrantKeypair()

const laterBy = (seconds: number): Date => new Date(NOW.getTime() + seconds * 1000)

const ASK = {
  clientId: 'client-1',
  clientName: 'Claude',
  redirectHost: 'client.example',
  scope: 'read',
  txn: 'txn-abc',
} as const

const GRANT = {
  approval: 'sealed-by-the-cms',
  clientId: 'client-1',
  scope: 'read-write',
  txn: 'txn-abc',
  userId: 42,
} as const

const toBase64Url = (text: string): string =>
  btoa(text).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

const halvesOf = (token: string): readonly [string, string] => {
  const [body = '', signature = ''] = token.split('.')
  return [body, signature]
}

const signedByWeb = async (claims: Record<string, unknown>): Promise<string> => {
  const body = toBase64Url(JSON.stringify(claims))
  const key = await crypto.subtle.importKey(
    'pkcs8',
    bytesFromBase64(WEB.signingKey),
    { name: 'Ed25519' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(body))
  return `${body}.${hexOf(signature)}`
}

describe('the consent request leg, which stays symmetric', () => {
  it('round-trips the claims the consent screen renders', async () => {
    const sealed = await sealConsentRequest(ASK, SECRET, NOW)
    await expect(openConsentRequest(sealed, SECRET, NOW)).resolves.toEqual(ASK)
  })

  it('refuses a token sealed with another secret', async () => {
    const sealed = await sealConsentRequest(ASK, OTHER_SECRET, NOW)
    await expect(openConsentRequest(sealed, SECRET, NOW)).resolves.toBeNull()
  })

  it('refuses once the window has passed', async () => {
    const sealed = await sealConsentRequest(ASK, SECRET, NOW)
    await expect(
      openConsentRequest(sealed, SECRET, laterBy(CONSENT_REQUEST_TTL_SECONDS - 1)),
    ).resolves.toEqual(ASK)
    await expect(
      openConsentRequest(sealed, SECRET, laterBy(CONSENT_REQUEST_TTL_SECONDS + 1)),
    ).resolves.toBeNull()
  })

  it('refuses a body edited after sealing', async () => {
    const sealed = await sealConsentRequest(ASK, SECRET, NOW)
    const [body, signature] = halvesOf(sealed)
    const forged = toBase64Url(
      JSON.stringify({ ...ASK, exp: 9_999_999_999, kind: 'mcp-consent-request' }),
    )
    expect(forged).not.toBe(body)
    await expect(openConsentRequest(`${forged}.${signature}`, SECRET, NOW)).resolves.toBeNull()
  })

  it('refuses a scope that is not one this product issues', async () => {
    const sealed = await sealConsentRequest(
      { ...ASK, scope: 'admin' } as unknown as typeof ASK,
      SECRET,
      NOW,
    )
    await expect(openConsentRequest(sealed, SECRET, NOW)).resolves.toBeNull()
  })

  it('refuses a malformed token rather than throwing', async () => {
    for (const token of ['', '.', 'no-dot-at-all', 'not-base64.deadbeef', 'a.b.c']) {
      await expect(openConsentRequest(token, SECRET, NOW)).resolves.toBeNull()
    }
  })

  it('compares the signature in constant time, so a truncated one is refused on length', async () => {
    const sealed = await sealConsentRequest(ASK, SECRET, NOW)
    const [body, signature] = halvesOf(sealed)
    await expect(
      openConsentRequest(`${body}.${signature.slice(0, -2)}`, SECRET, NOW),
    ).resolves.toBeNull()
    await expect(openConsentRequest(`${body}.${signature}0`, SECRET, NOW)).resolves.toBeNull()
  })

  it('verifies the signature before it parses the body', async () => {
    const sealed = await sealConsentRequest(ASK, SECRET, NOW)
    const [body] = halvesOf(sealed)
    const parse = vi.spyOn(JSON, 'parse')

    await expect(openConsentRequest(`${body}.${'0'.repeat(64)}`, SECRET, NOW)).resolves.toBeNull()

    expect(parse).not.toHaveBeenCalled()
    parse.mockRestore()
  })
})

describe('the consent grant leg, which only the web app can sign', () => {
  it('round-trips the claims the CMS mints from', async () => {
    const sealed = await sealConsentGrant(GRANT, WEB.signingKey, NOW)
    await expect(openConsentGrant(sealed, WEB.publicKey, NOW)).resolves.toEqual(GRANT)
  })

  it('refuses a grant signed by any other private key', async () => {
    const forged = await sealConsentGrant(GRANT, IMPOSTOR.signingKey, NOW)
    await expect(openConsentGrant(forged, WEB.publicKey, NOW)).resolves.toBeNull()
    await expect(openConsentGrant(forged, IMPOSTOR.publicKey, NOW)).resolves.toEqual(GRANT)
  })

  it('cannot be signed by the public half, so holding it mints nothing', async () => {
    await expect(sealConsentGrant(GRANT, WEB.publicKey, NOW)).rejects.toThrow()
  })

  it('expires far sooner than the request it answers', async () => {
    expect(CONSENT_GRANT_TTL_SECONDS).toBeLessThan(CONSENT_REQUEST_TTL_SECONDS)
    const sealed = await sealConsentGrant(GRANT, WEB.signingKey, NOW)
    await expect(
      openConsentGrant(sealed, WEB.publicKey, laterBy(CONSENT_GRANT_TTL_SECONDS + 1)),
    ).resolves.toBeNull()
  })

  it('refuses a userId that is not a whole number', async () => {
    for (const userId of [1.5, Number.NaN, '42']) {
      const sealed = await sealConsentGrant(
        { ...GRANT, userId } as unknown as typeof GRANT,
        WEB.signingKey,
        NOW,
      )
      await expect(openConsentGrant(sealed, WEB.publicKey, NOW)).resolves.toBeNull()
    }
  })

  it('refuses a body edited after signing', async () => {
    const sealed = await sealConsentGrant(GRANT, WEB.signingKey, NOW)
    const [, signature] = halvesOf(sealed)
    const forged = toBase64Url(
      JSON.stringify({ ...GRANT, exp: 9_999_999_999, kind: 'mcp-consent-grant', userId: 1 }),
    )
    await expect(openConsentGrant(`${forged}.${signature}`, WEB.publicKey, NOW)).resolves.toBeNull()
  })

  it('refuses a malformed token rather than throwing', async () => {
    for (const token of ['', '.', 'no-dot-at-all', 'not-base64.deadbeef', 'a.b.c', 'a.zzzz']) {
      await expect(openConsentGrant(token, WEB.publicKey, NOW)).resolves.toBeNull()
    }
  })

  it('refuses a wrong-length signature before the verifier, which a 64-byte one does reach', async () => {
    const sealed = await sealConsentGrant(GRANT, WEB.signingKey, NOW)
    const [body] = halvesOf(sealed)
    const verify = vi.spyOn(crypto.subtle, 'verify')

    for (const signature of ['deadbeef', '0'.repeat(64), '0'.repeat(126), '0'.repeat(130)]) {
      await expect(openConsentGrant(`${body}.${signature}`, WEB.publicKey, NOW)).resolves.toBeNull()
    }

    expect(verify).not.toHaveBeenCalled()
    await expect(openConsentGrant(sealed, WEB.publicKey, NOW)).resolves.not.toBeNull()
    expect(verify).toHaveBeenCalledTimes(1)
    verify.mockRestore()
  })

  it('verifies the signature before it parses the body', async () => {
    const sealed = await sealConsentGrant(GRANT, WEB.signingKey, NOW)
    const [body] = halvesOf(sealed)
    const parse = vi.spyOn(JSON, 'parse')

    await expect(
      openConsentGrant(`${body}.${'0'.repeat(128)}`, WEB.publicKey, NOW),
    ).resolves.toBeNull()

    expect(parse).not.toHaveBeenCalled()
    parse.mockRestore()
  })
})

describe('the two legs are not interchangeable', () => {
  it('will not open a request token as a grant', async () => {
    const sealed = await sealConsentRequest(ASK, SECRET, NOW)
    await expect(openConsentGrant(sealed, WEB.publicKey, NOW)).resolves.toBeNull()
  })

  it('will not open a grant token as a request', async () => {
    const sealed = await sealConsentGrant(GRANT, WEB.signingKey, NOW)
    await expect(openConsentRequest(sealed, SECRET, NOW)).resolves.toBeNull()
  })

  it('will not open a validly signed token whose kind names the other leg', async () => {
    const wrongKind = await signedByWeb({
      ...GRANT,
      exp: Math.floor(laterBy(60).getTime() / 1000),
      kind: 'mcp-consent-request',
    })
    await expect(openConsentGrant(wrongKind, WEB.publicKey, NOW)).resolves.toBeNull()
  })

  it('opens a token the web key signed only when the kind matches', async () => {
    const rightKind = await signedByWeb({
      ...GRANT,
      exp: Math.floor(laterBy(60).getTime() / 1000),
      kind: 'mcp-consent-grant',
    })
    await expect(openConsentGrant(rightKind, WEB.publicKey, NOW)).resolves.toEqual(GRANT)
  })
})

describe('an unset key', () => {
  it('opens nothing, rather than accepting everything', async () => {
    const sealed = await sealConsentGrant(GRANT, WEB.signingKey, NOW)
    await expect(openConsentGrant(sealed, '', NOW)).resolves.toBeNull()
  })

  it('refuses a public key that is not a key at all, rather than throwing', async () => {
    const sealed = await sealConsentGrant(GRANT, WEB.signingKey, NOW)
    await expect(openConsentGrant(sealed, 'not-a-key', NOW)).resolves.toBeNull()
  })

  it('refuses to seal at all, and says which key is missing', async () => {
    await expect(sealConsentGrant(GRANT, '', NOW)).rejects.toThrow('MCP_GRANT_SIGNING_KEY')
    await expect(sealConsentRequest(ASK, '', NOW)).rejects.toThrow('MCP_CONSENT_REQUEST_SECRET')
  })
})

describe('the decline and the session approval', () => {
  const DECLINE = { clientId: 'client-1', txn: 'txn-abc' } as const

  const APPROVAL = { sid: 'sid-1', txn: 'txn-abc', userId: 42 } as const

  it('round-trip under the secret that sealed them', async () => {
    const declined = await sealConsentDecline(DECLINE, SECRET, NOW)
    const approved = await sealSessionApproval(APPROVAL, SECRET, NOW)

    await expect(openConsentDecline(declined, SECRET, NOW)).resolves.toEqual(DECLINE)
    await expect(openSessionApproval(approved, SECRET, NOW)).resolves.toEqual(APPROVAL)
    await expect(openConsentDecline(declined, OTHER_SECRET, NOW)).resolves.toBeNull()
    await expect(openSessionApproval(approved, OTHER_SECRET, NOW)).resolves.toBeNull()
  })

  it('cannot be spent as each other, or as the request they share a secret with', async () => {
    const ask = await sealConsentRequest(ASK, SECRET, NOW)
    const declined = await sealConsentDecline(DECLINE, SECRET, NOW)
    const approved = await sealSessionApproval(APPROVAL, SECRET, NOW)

    await expect(openConsentDecline(ask, SECRET, NOW)).resolves.toBeNull()
    await expect(openConsentDecline(approved, SECRET, NOW)).resolves.toBeNull()
    await expect(openSessionApproval(declined, SECRET, NOW)).resolves.toBeNull()
    await expect(openConsentRequest(declined, SECRET, NOW)).resolves.toBeNull()
  })

  it('lets an approval lapse with the grant that carries it', async () => {
    const approved = await sealSessionApproval(APPROVAL, SECRET, NOW)

    await expect(
      openSessionApproval(approved, SECRET, laterBy(CONSENT_GRANT_TTL_SECONDS + 1)),
    ).resolves.toBeNull()
  })
})

describe('newTransactionId', () => {
  it('is url-safe and does not repeat', () => {
    const minted = Array.from({ length: 64 }, () => newTransactionId())
    expect(new Set(minted).size).toBe(minted.length)
    for (const id of minted) {
      expect(id).toMatch(/^[A-Za-z0-9_-]+$/)
    }
  })
})
