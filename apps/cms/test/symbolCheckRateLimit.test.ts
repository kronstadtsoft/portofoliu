import { beforeEach, describe, expect, it, vi } from 'vitest'
import wranglerExampleSource from '../wrangler.example.jsonc?raw'
import wranglerSource from '../wrangler.jsonc?raw'

const withoutComments = (source: string): string =>
  source
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n')

const counted = new Map<string, number>()

const PER_MINUTE = 15

const env = {
  SYMBOL_CHECK_LIMITER: {
    limit: ({ key }: { key: string }) => {
      const seen = (counted.get(key) ?? 0) + 1
      counted.set(key, seen)
      return Promise.resolve({ success: seen <= PER_MINUTE })
    },
  },
}

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env }) }))

const { TOO_MANY_SYMBOL_CHECKS_MESSAGE } = await import('../src/hooks/symbolCheck')
const { PERSONAL_KEY_STRATEGY } = await import('../src/access/apiKey')
const { feed, harness, never, quoted, refusal, run } = await import('./fakes/symbolCheck')

interface RateLimitBinding {
  readonly name?: string
  readonly namespace_id?: string
  readonly simple?: { readonly limit?: number; readonly period?: number }
}

interface WranglerConfig {
  readonly ratelimits?: readonly RateLimitBinding[]
}

const liveConfig = JSON.parse(withoutComments(wranglerSource)) as WranglerConfig
const exampleConfig = JSON.parse(withoutComments(wranglerExampleSource)) as WranglerConfig

beforeEach(() => {
  counted.clear()
})

describe('SYMBOL_CHECK_LIMITER', () => {
  it('is declared with namespace 2007 and 15/60s in both wrangler configs', () => {
    const expected = {
      name: 'SYMBOL_CHECK_LIMITER',
      namespace_id: '2007',
      simple: { limit: 15, period: 60 },
    }

    expect(liveConfig.ratelimits).toContainEqual(expected)
    expect(exampleConfig.ratelimits).toContainEqual(expected)
  })

  it('blocks excessive uncached live probes per user without hitting upstream', async () => {
    let upstreamCalls = 0
    const resolve = (symbol: string) => {
      upstreamCalls += 1
      return Promise.resolve(quoted(symbol))
    }

    const member = { id: 7, role: 'member', status: 'active' }

    for (let index = 0; index < PER_MINUTE; index += 1) {
      const { result } = await run(resolve, feed(`SYM${index}`), harness({ user: member }))
      expect(result).toEqual({ valuation: 'price-feed', symbol: `SYM${index}` })
    }

    const blocked = await refusal(never, feed('OVER16'), harness({ user: member }))

    expect(blocked).toBe(TOO_MANY_SYMBOL_CHECKS_MESSAGE)
    expect(upstreamCalls).toBe(PER_MINUTE)
    expect(counted.get('symbol-check:7')).toBe(PER_MINUTE + 1)
  })

  it('applies to personal API-key callers and anonymous callers, and skips agent callers', async () => {
    const apiKeyMember = {
      id: 9,
      role: 'member',
      status: 'active',
      _strategy: PERSONAL_KEY_STRATEGY,
      _apiKey: { id: 3, scope: 'read-write' },
    }

    for (let index = 0; index < PER_MINUTE; index += 1) {
      await run(
        (symbol) => Promise.resolve(quoted(symbol)),
        feed(`K${index}`),
        harness({ user: apiKeyMember }),
      )
    }

    expect(await refusal(never, feed('KOVER'), harness({ user: apiKeyMember }))).toBe(
      TOO_MANY_SYMBOL_CHECKS_MESSAGE,
    )
    expect(counted.get('symbol-check:9')).toBe(PER_MINUTE + 1)

    await run((symbol) => Promise.resolve(quoted(symbol)), feed('ANON1'), harness())
    expect(counted.get('symbol-check:anon')).toBe(1)

    const agent = { id: 4, role: 'agent', status: 'active' }
    for (let index = 0; index < PER_MINUTE + 3; index += 1) {
      await run(
        (symbol) => Promise.resolve(quoted(symbol)),
        feed(`AG${index}`),
        harness({ user: agent }),
      )
    }
    expect(counted.has('symbol-check:4')).toBe(false)
  })

  it('does not spend rate-limit tokens when D1 cache short-circuits the check', async () => {
    const member = { id: 12, role: 'member', status: 'active' }
    const recentAt = new Date(Date.now() - 60_000).toISOString()

    // Exhaust the member's uncached quota first.
    for (let index = 0; index < PER_MINUTE; index += 1) {
      await run(
        (symbol) => Promise.resolve(quoted(symbol)),
        feed(`MISS${index}`),
        harness({ user: member }),
      )
    }
    expect(await refusal(never, feed('MISSOVER'), harness({ user: member }))).toBe(
      TOO_MANY_SYMBOL_CHECKS_MESSAGE,
    )

    // A symbol already cached in D1 still succeeds with zero upstream calls and zero limiter spend.
    const countBefore = counted.get('symbol-check:12') ?? 0
    const cachedHarness = harness({
      user: member,
      prices: [{ symbol: 'AAPL', price: 210, checkedAt: recentAt }],
    })
    const { result } = await run(never, feed('AAPL'), cachedHarness)

    expect(result).toEqual({ valuation: 'price-feed', symbol: 'AAPL' })
    expect(counted.get('symbol-check:12')).toBe(countBefore)
  })
})
