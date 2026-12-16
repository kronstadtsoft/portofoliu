// biome-ignore lint/correctness/noNodejsModules: Matches Payload's local auth strategy directly (node:crypto pbkdf2 + timingSafeEqual), including 512-byte legacy hashes.
import { pbkdf2, timingSafeEqual } from 'node:crypto'
import { normalisePassword } from '@portfolio/shared'

// Cloudflare Workers' runtime (workerd) enforces a hard 100,000-iteration ceiling on PBKDF2
// across both WebCrypto and node:crypto, rejecting Payload's 600,000 default with
// NotSupportedError in production even though local miniflare accepts it. Payload is configured
// with `auth.passwordHashIterations: PASSWORD_HASH_ITERATIONS`, which writes hashes under the
// `pbkdf2-sha256-100k-v1:` prefix.
const PASSWORD_HASH_ITERATIONS = 100_000 as const

// Payload 3.93+ local-strategy hash formats, reproduced so a password can be checked without
// Payload's login (which opens a session each time).
const HASH_FORMATS = [
  { prefix: 'pbkdf2-sha256-100k-v1:', iterations: PASSWORD_HASH_ITERATIONS, keyLength: 32 },
  { prefix: 'pbkdf2-sha256-v1:', iterations: 600_000, keyLength: 32 },
] as const

const DECOY = { iterations: PASSWORD_HASH_ITERATIONS, keyLength: 32 } as const

const LEGACY = { iterations: 25_000, keyLength: 512 } as const

const DECOY_SALT = 'portofoliu-password-check-decoy'

const derive = (password: string, salt: string, iterations: number, keyLength: number) =>
  new Promise<Buffer | null>((resolve) => {
    pbkdf2(password, salt, iterations, keyLength, 'sha256', (error, key) =>
      resolve(error === null ? key : null),
    )
  })

// The same work as checking a real password on Cloudflare Workers, for an address that has none
// to check. Must stay within the 100,000-iteration runtime ceiling or `pbkdf2` rejects at once.
const spendOneHash = async (password: string): Promise<void> => {
  await derive(password, DECOY_SALT, DECOY.iterations, DECOY.keyLength)
}

interface StoredPassword {
  readonly hash?: unknown
  readonly salt?: unknown
}

const hashParameters = (
  hash: string,
): { digest: string; iterations: number; keyLength: number } => {
  for (const format of HASH_FORMATS) {
    if (hash.startsWith(format.prefix)) {
      return {
        digest: hash.slice(format.prefix.length),
        iterations: format.iterations,
        keyLength: format.keyLength,
      }
    }
  }
  return { digest: hash, iterations: LEGACY.iterations, keyLength: LEGACY.keyLength }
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
  const { digest, iterations, keyLength } = hashParameters(hash)
  const expected = Buffer.from(digest, 'hex')
  const derived = await derive(normalisePassword(password), salt, iterations, keyLength)
  return (
    derived !== null && derived.length === expected.length && timingSafeEqual(derived, expected)
  )
}

export { PASSWORD_HASH_ITERATIONS, passwordMatches, spendOneHash }
