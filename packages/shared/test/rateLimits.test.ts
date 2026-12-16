import { describe, expect, it } from 'vitest'
import type { WorkerLog } from '../src/log'
import { type RateLimiter, withinRateLimit } from '../src/rateLimits'
import { addressLimitKey, sha256Hex } from '../src/secrets'

const BINDING = 'PUBLIC_AUTH_LIMITER'

const KEY = 'auth:203.0.113.9'

const THREW = 'the rate limit binding is unavailable'

// What docs/operations.md tells an operator to search Workers Logs for.
const RUNBOOK_PHRASE = 'is not bound to this worker'

interface Recorded {
  readonly level: string
  readonly msg: string
  readonly extra: Record<string, unknown> | undefined
}

const recorder = (): { readonly lines: Recorded[]; readonly log: WorkerLog } => {
  const lines: Recorded[] = []

  return {
    lines,
    log: (level, msg, extra) => {
      lines.push({ level, msg, extra })
    },
  }
}

const answering = (success: boolean): RateLimiter => ({
  limit: () => Promise.resolve({ success }),
})

const broken: RateLimiter = {
  limit: () => Promise.reject(new Error(THREW)),
}

const ask = async (limiter: RateLimiter | undefined) => {
  const { lines, log } = recorder()
  const allowed = await withinRateLimit({ binding: BINDING, key: KEY, limiter, log })

  return { allowed, lines }
}

describe('a limiter that is there and answering', () => {
  it('serves what it allows and refuses what it does not, saying nothing either way', async () => {
    await expect(ask(answering(true))).resolves.toEqual({ allowed: true, lines: [] })
    await expect(ask(answering(false))).resolves.toEqual({ allowed: false, lines: [] })
  })

  it('meters on the key it was handed, so two callers land in two buckets', async () => {
    const asked: string[] = []
    const limiter: RateLimiter = {
      limit: ({ key }) => {
        asked.push(key)

        return Promise.resolve({ success: true })
      },
    }
    const { log } = recorder()

    await withinRateLimit({ binding: BINDING, key: KEY, limiter, log })
    await withinRateLimit({ binding: BINDING, key: 'auth:198.51.100.4', limiter, log })

    expect(asked).toEqual([KEY, 'auth:198.51.100.4'])
  })
})

describe('a limiter that is missing from the worker', () => {
  it('serves the request rather than taking down the form it guards', async () => {
    const { allowed } = await ask(undefined)

    expect(allowed).toBe(true)
  })

  it('leaves one error line naming the binding and the block that binds it', async () => {
    const { lines } = await ask(undefined)

    expect(lines).toHaveLength(1)
    expect(lines[0]?.level).toBe('error')
    expect(lines[0]?.msg).toContain(BINDING)
    expect(lines[0]?.msg).toContain('"ratelimits"')
    expect(lines[0]?.extra).toBeUndefined()
  })
})

describe('a limiter that is bound but did not answer', () => {
  it('serves the request, a broken limiter being no reason to refuse traffic', async () => {
    const { allowed } = await ask(broken)

    expect(allowed).toBe(true)
  })

  it('carries the cause, which is the whole difference from a limiter that is absent', async () => {
    const { lines } = await ask(broken)

    expect(lines).toHaveLength(1)
    expect(lines[0]?.level).toBe('error')
    expect(lines[0]?.extra).toEqual({ err: THREW })
  })

  it('flattens a thrown non-Error rather than logging "[object Object]"', async () => {
    const { lines } = await ask({ limit: () => Promise.reject('a bare string') })

    expect(lines[0]?.extra).toEqual({ err: 'a bare string' })
  })
})

describe('the phrase the runbook sends an operator looking for', () => {
  it('appears on the absent line, which is the one a deploy caused', async () => {
    const { lines } = await ask(undefined)

    expect(lines[0]?.msg).toContain(RUNBOOK_PHRASE)
  })

  it('stays off the line a working binding wrote, so the query does not cry wolf', async () => {
    const { lines } = await ask(broken)

    expect(lines[0]?.msg).not.toContain(RUNBOOK_PHRASE)
  })
})

describe('the key a per-address limit counts under', () => {
  it('is the same for one address however it was typed, and never contains it', async () => {
    const typed = await addressLimitKey('a-worker-secret', 'login', '  Ana@Example.RO ')
    const plain = await addressLimitKey('a-worker-secret', 'login', 'ana@example.ro')

    expect(typed).toBe(plain)
    expect(typed).toMatch(/^login:[0-9a-f]{64}$/)
    expect(typed).not.toContain('ana')
  })

  it('differs by secret and by purpose, so no list of addresses can recompute it', async () => {
    const base = await addressLimitKey('a-worker-secret', 'login', 'ana@example.ro')

    expect(await addressLimitKey('another-secret', 'login', 'ana@example.ro')).not.toBe(base)
    expect(
      (await addressLimitKey('a-worker-secret', 'cms-login', 'ana@example.ro')).slice(10),
    ).not.toBe(base.slice(6))
    expect(base.slice(6)).not.toBe(await sha256Hex('ana@example.ro'))
  })
})
