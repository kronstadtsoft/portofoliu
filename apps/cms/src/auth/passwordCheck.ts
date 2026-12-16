// biome-ignore lint/correctness/noNodejsModules: Workers' WebCrypto caps PBKDF2 at 100 000 iterations; Payload hashes with node:crypto at 600 000, and a check must cost the same.
import { pbkdf2, timingSafeEqual } from 'node:crypto'
import { normalisePassword } from '@portfolio/shared'

// Payload's local-strategy hash formats, reproduced so a password can be checked without
// Payload's login, which would open a session each time. test/passwordCheck.test.ts pins them
// to a hash Payload itself wrote.
const CURRENT_PREFIX = 'pbkdf2-sha256-v1:'

const CURRENT = { iterations: 600_000, keyLength: 32 } as const

const LEGACY = { iterations: 25_000, keyLength: 512 } as const

const DECOY_SALT = 'portofoliu-password-check-decoy'

const derive = (password: string, salt: string, iterations: number, keyLength: number) =>
  new Promise<Buffer | null>((resolve) => {
    pbkdf2(password, salt, iterations, keyLength, 'sha256', (error, key) =>
      resolve(error === null ? key : null),
    )
  })

// The same work as checking a real password, for an address that has none to check.
const spendOneHash = async (password: string): Promise<void> => {
  await derive(password, DECOY_SALT, CURRENT.iterations, CURRENT.keyLength)
}

interface StoredPassword {
  readonly hash?: unknown
  readonly salt?: unknown
}

const passwordMatches = async (
  stored: StoredPassword | null,
  password: string,
): Promise<boolean> => {
  const { hash, salt } = stored ?? {}
  if (typeof hash !== 'string' || typeof salt !== 'string' || password === '') {
    await spendOneHash(password)
    return false
  }
  const current = hash.startsWith(CURRENT_PREFIX)
  const { iterations, keyLength } = current ? CURRENT : LEGACY
  const expected = Buffer.from(current ? hash.slice(CURRENT_PREFIX.length) : hash, 'hex')
  const derived = await derive(normalisePassword(password), salt, iterations, keyLength)
  return (
    derived !== null && derived.length === expected.length && timingSafeEqual(derived, expected)
  )
}

export { passwordMatches, spendOneHash }
