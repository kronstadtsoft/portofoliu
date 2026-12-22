import { describe, expect, it } from 'vitest'
import {
  bearerTokenOf,
  isMobileApiPath,
  openMobileAuthCode,
  parseMobileAuthParams,
  pkceChallengeOf,
  pkceMatches,
  rejectBrowserOriginOnMobileApi,
  sealMobileAuthCode,
} from '../app/lib/mobile-auth.server'

const SECRET = 'test-signup-secret-at-least-32-bytes-long'
const VERIFIER = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~'

describe('PKCE and mobile auth codes', () => {
  it('verifies matching S256 verifier and refuses mismatched or malformed values', async () => {
    const challenge = await pkceChallengeOf(VERIFIER)
    expect(await pkceMatches(VERIFIER, challenge)).toBe(true)
    expect(await pkceMatches(`${VERIFIER}x`, challenge)).toBe(false)
    expect(await pkceMatches('too-short', challenge)).toBe(false)
  })

  it('seals and opens a short-lived auth code bound to its PKCE challenge', async () => {
    const now = new Date('2026-12-20T12:00:00.000Z')
    const challenge = await pkceChallengeOf(VERIFIER)
    const code = await sealMobileAuthCode(
      SECRET,
      { token: 'jwt-session-token', exp: 1_800_000_000, challenge, userId: 42 },
      now,
    )

    const opened = await openMobileAuthCode(SECRET, code, VERIFIER, new Date(now.getTime() + 5000))
    expect(opened).toEqual({ token: 'jwt-session-token', exp: 1_800_000_000, userId: 42 })

    // Wrong verifier
    expect(await openMobileAuthCode(SECRET, code, `${VERIFIER}a`, now)).toBeNull()
    // Wrong secret
    expect(await openMobileAuthCode('other-secret', code, VERIFIER, now)).toBeNull()
    // Expired after 60s
    expect(
      await openMobileAuthCode(SECRET, code, VERIFIER, new Date(now.getTime() + 61_000)),
    ).toBeNull()
    // Tampered ciphertext
    const tampered = `${code.slice(0, -2)}${code.endsWith('AA') ? 'BB' : 'AA'}`
    expect(await openMobileAuthCode(SECRET, tampered, VERIFIER, now)).toBeNull()
  })

  it('validates /mobile-auth query parameters strictly', async () => {
    const challenge = await pkceChallengeOf(VERIFIER)
    const valid = parseMobileAuthParams(
      new URLSearchParams({
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: 'state-12345678',
      }),
    )
    expect(valid).toEqual({ challenge, state: 'state-12345678' })

    expect(
      parseMobileAuthParams(
        new URLSearchParams({
          code_challenge: challenge,
          code_challenge_method: 'plain',
          state: 'state-12345678',
        }),
      ),
    ).toBeNull()
    expect(
      parseMobileAuthParams(
        new URLSearchParams({
          code_challenge: challenge,
          code_challenge_method: 'S256',
          state: 'short',
        }),
      ),
    ).toBeNull()
  })
})

describe('mobile API path and browser-origin isolation', () => {
  it('identifies /api/mobile paths cleanly', () => {
    expect(isMobileApiPath('/api/mobile')).toBe(true)
    expect(isMobileApiPath('/api/mobile/dashboard')).toBe(true)
    expect(isMobileApiPath('/api/mobile2')).toBe(false)
    expect(isMobileApiPath('/settings')).toBe(false)
  })

  it('rejects any request carrying browser Origin or Sec-Fetch-Site headers', () => {
    const withOrigin = new Request('https://portofoliu.app/api/mobile/dashboard', {
      headers: { Origin: 'https://portofoliu.app' },
    })
    expect(rejectBrowserOriginOnMobileApi(withOrigin)?.status).toBe(403)

    const withFetchSite = new Request('https://portofoliu.app/api/mobile/dashboard', {
      headers: { 'Sec-Fetch-Site': 'same-origin' },
    })
    expect(rejectBrowserOriginOnMobileApi(withFetchSite)?.status).toBe(403)

    const native = new Request('https://portofoliu.app/api/mobile/dashboard', {
      headers: { Authorization: 'Bearer abc.def.ghi' },
    })
    expect(rejectBrowserOriginOnMobileApi(native)).toBeNull()
  })

  it('extracts Bearer tokens only and ignores cookies', () => {
    expect(
      bearerTokenOf(
        new Request('https://portofoliu.app/api/mobile/auth/me', {
          headers: { Authorization: 'Bearer tok-123' },
        }),
      ),
    ).toBe('tok-123')
    expect(
      bearerTokenOf(
        new Request('https://portofoliu.app/api/mobile/auth/me', {
          headers: { Cookie: '__Host-payload-token=tok-123' },
        }),
      ),
    ).toBeNull()
  })
})
