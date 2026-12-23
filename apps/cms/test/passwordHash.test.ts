import { describe, expect, it, vi } from 'vitest'
import { PASSWORD_HASH_ITERATIONS, passwordMatches, spendOneHash } from '../src/auth/passwordCheck'
import payloadConfigSource from '../src/payload.config.ts?raw'
import { HELD_PASSWORD, STORED_PASSWORD } from './fakes/password'

const derived = vi.hoisted(() => vi.fn())

vi.mock('node:crypto', async (original) => {
  const real = await original<typeof import('node:crypto')>()
  return {
    ...real,
    pbkdf2: (...args: Parameters<typeof real.pbkdf2>) => {
      derived(args[2])
      real.pbkdf2(...args)
    },
  }
})

const CLOUDFLARE_WORKERS_PBKDF2_LIMIT = 100_000

const STORED_600K_PASSWORD = {
  salt: '23f27cf97c7396346f0b5765f60f2da67d480f925ff156dc6129fde73ade101e',
  hash: 'pbkdf2-sha256-v1:91ccc9c57db3fd28a8db89491ba5bf250713b73a3cc9933553a53a3322fa6f04',
}

// Legacy pre-3.90 Payload format: 25,000 PBKDF2-SHA256 iterations, 512-byte (1024-hex) key.
const STORED_LEGACY_PASSWORD = {
  salt: '7f4e3d2c1b0a9876543210fedcba9876543210abcdef0123456789abcdef0123',
  hash:
    '9515f51cab6751a00bc7fbc78c7f3fd5413e070e8fc7c613b20f1899c13b13f2' +
    'c5fcf6ea12f40053e27a1cd7dff60081880488daaa09b0d421bbe82a9089f233' +
    'dc33a48544ac8eb27beb3247a4b1dcb2fa1f82805bc9126c28b253e1d287d8ab' +
    'ca59398b32b27b6c712f69a2b9fdef15c655013637dd2dfa3a0a3d27e39dada5' +
    '8fb8b0a3e73132b69c74b848ee2e8487b147c8890f461c1a7409e58aeabf358e' +
    '92f9dd86e82e5ceaf737c2321ee991a471857196855f858c190de5c4a738bd9a' +
    'f3463d6c711bddfc0404532162ffbd6eab8550705d7fc5d23820667a662440ee' +
    '1c023143120ca7e8eca719267d89d1bf71715871bdd1c5a70c04d98e9adbea66' +
    '01a45aaa75e3cbd81d6de4338b955ad5eac8b91eb86adbdacf6b44149c326dbe' +
    '60f647702e7c0eea9ba550e571442f3cbeb7b716d481e16012c33e7741bf9a3a' +
    '65588b2d8c05068bdeb373b473b4981c3f0bc635ec050fdbf129f13334e7e16c' +
    '79397014b109950cc4052eac435fa44580f1e5a8a2d2295779590102e0765d32' +
    '07783b7e458caf4ab1fa5ab51372e85ae5e8fae60e9c73b0c1688c70de579727' +
    '750b0b0e729ba7bf15a1e0faa244789f5ec5efa59668b1893b0fbc54c739ab5e' +
    '9430437205f520a56332234f1f691b0ae7afac99de70e8eadfd993a83835fc5e' +
    'd7d786ed3948cf3167d9b8b3bba55cabf500de25fddb0dc935eba1e97340db5d',
}

describe('Cloudflare Workers PBKDF2 compatibility', () => {
  it('pins Payload password hashing to the 100,000-iteration Workers ceiling', () => {
    expect(PASSWORD_HASH_ITERATIONS).toBe(CLOUDFLARE_WORKERS_PBKDF2_LIMIT)
    expect(payloadConfigSource).toMatch(/passwordHashIterations:\s*PASSWORD_HASH_ITERATIONS/)
  })

  it('verifies 100k, 600k and legacy 25k Payload password hash formats', async () => {
    for (const stored of [STORED_PASSWORD, STORED_600K_PASSWORD, STORED_LEGACY_PASSWORD]) {
      expect(await passwordMatches(stored, HELD_PASSWORD)).toBe(true)
      expect(await passwordMatches(stored, `${HELD_PASSWORD}!`)).toBe(false)
    }
  })

  it('spends exactly one hash, at the Workers iteration ceiling, on an unknown address', async () => {
    derived.mockClear()
    await spendOneHash(HELD_PASSWORD)

    expect(derived.mock.calls).toEqual([[CLOUDFLARE_WORKERS_PBKDF2_LIMIT]])
  })
})
