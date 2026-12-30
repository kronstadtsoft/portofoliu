import { readTwoStepCode } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import {
  base32,
  matchingStep,
  mintRecoveryCode,
  mintTotpSecret,
  otpauthUri,
  totpAt,
} from '../src/auth/totp'

// The SHA-1 key and the last six digits of the codes in RFC 6238, appendix B.
const RFC_SECRET = base32(new TextEncoder().encode('12345678901234567890'))

const RFC_CODES = [
  [59, '287082'],
  [1_111_111_109, '081804'],
  [1_111_111_111, '050471'],
  [1_234_567_890, '005924'],
  [2_000_000_000, '279037'],
  [20_000_000_000, '353130'],
] as const

const at = (seconds: number): Date => new Date(seconds * 1000)

describe('the codes of an authenticator app', () => {
  it.each(RFC_CODES)('are those of RFC 6238 at %i seconds', async (seconds, code) => {
    expect(await totpAt(RFC_SECRET, at(seconds))).toBe(code)
  })

  it('are accepted one step early or late, and no further', async () => {
    const now = 1_234_567_890
    const code = await totpAt(RFC_SECRET, at(now))
    const step = Math.floor(now / 30)

    for (const offset of [-30, 0, 30]) {
      expect(await matchingStep(RFC_SECRET, code, at(now + offset))).toBe(step)
    }
    for (const offset of [-60, 60]) {
      expect(await matchingStep(RFC_SECRET, code, at(now + offset))).toBeNull()
    }
  })

  it('come from a fresh 160-bit secret, written the way apps read it', () => {
    const secret = mintTotpSecret()
    expect(secret).toMatch(/^[A-Z2-7]{32}$/)
    expect(mintTotpSecret()).not.toBe(secret)
    const uri = new URL(otpauthUri(secret, 'ana+1@example.com'))
    expect(uri.protocol).toBe('otpauth:')
    expect(decodeURIComponent(uri.pathname)).toContain('Portofoliu:ana+1@example.com')
    expect(uri.searchParams.get('secret')).toBe(secret)
    expect(uri.searchParams.get('issuer')).toBe('Portofoliu')
  })
})

describe('a typed code', () => {
  it('may hold spaces, dashes and small letters', () => {
    const recovery = mintRecoveryCode()
    expect(readTwoStepCode(' 123 456 ')).toEqual({ kind: 'totp', code: '123456' })
    expect(readTwoStepCode((recovery.match(/.{4}/g) ?? []).join('-').toLowerCase())).toEqual({
      kind: 'recovery',
      code: recovery,
    })
  })

  it.each(['', '12345', '1234567', 'abcdef', 'ABCD-EFGH-IJKL-MNO1'])('is refused: %j', (typed) => {
    expect(readTwoStepCode(typed)).toBeNull()
  })
})
