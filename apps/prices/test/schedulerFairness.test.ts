import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { planSymbols } from '../src/lookup'
import { runRefresh } from '../src/run'
import {
  keepScheduleAttempts,
  MAX_SCHEDULE_ATTEMPTS,
  SCHEDULE_ATTEMPTS_KEY,
  SCHEDULE_ATTEMPTS_TTL_MS,
  settleScheduleAttempts,
  updateScheduleAttempts,
} from '../src/scheduleState'
import { createFakeBucket, createFakeMailer } from './fakes/bindings'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('planSymbols tick-fair rotation', () => {
  it('rotates 100 watched symbols across ticks using lastAttemptedAt instead of starving #51+', () => {
    const watchedSymbols = Array.from({ length: 100 }, (_, i) => `W${String(i).padStart(3, '0')}`)
    const tenant = { heldSymbols: [], watchedSymbols }

    const tick1 = planSymbols([tenant], { maxWatchedPerTenant: 50, lastAttemptedAt: new Map() })
    expect(tick1.watchedSymbols).toEqual(watchedSymbols.slice(0, 50))

    const afterTick1 = updateScheduleAttempts(
      new Map(),
      tick1.watchedSymbols,
      new Date('2026-08-01T00:00:00.000Z'),
    )
    const tick2 = planSymbols([tenant], { maxWatchedPerTenant: 50, lastAttemptedAt: afterTick1 })
    expect(tick2.watchedSymbols).toEqual(watchedSymbols.slice(50, 100))

    const afterTick2 = updateScheduleAttempts(
      afterTick1,
      tick2.watchedSymbols,
      new Date('2026-08-01T00:15:00.000Z'),
    )
    const tick3 = planSymbols([tenant], { maxWatchedPerTenant: 50, lastAttemptedAt: afterTick2 })
    expect(tick3.watchedSymbols).toEqual(watchedSymbols.slice(0, 50))
  })

  it('prevents persistently failing held symbols from starving healthy held symbols under caps', () => {
    const tenant = {
      heldSymbols: ['FAIL1', 'FAIL2', 'HEALTHY1', 'HEALTHY2'],
      watchedSymbols: [],
    }
    const lastCheckedAt = new Map<string, string>([
      ['HEALTHY1', '2026-08-01T00:00:00.000Z'],
      ['HEALTHY2', '2026-08-01T00:01:00.000Z'],
    ])

    // Tick 1: FAIL1 and FAIL2 have never had checkedAt, so they go first with HEALTHY1; HEALTHY2 is deferred.
    const tick1 = planSymbols([tenant], {
      maxHeldPerTenant: 3,
      lastCheckedAt,
      lastAttemptedAt: new Map(),
    })
    expect(tick1.heldSymbols).toEqual(['FAIL1', 'FAIL2', 'HEALTHY1'])
    expect(tick1.deferredHeldCount).toBe(1)

    // FAIL1 and FAIL2 fail again so their checkedAt never advances, but lastAttemptedAt advances!
    const afterTick1 = updateScheduleAttempts(
      new Map(),
      tick1.heldSymbols,
      new Date('2026-08-01T00:15:00.000Z'),
    )
    const tick2 = planSymbols([tenant], {
      maxHeldPerTenant: 3,
      lastCheckedAt: new Map([
        ['HEALTHY1', '2026-08-01T00:15:00.000Z'],
        ['HEALTHY2', '2026-08-01T00:01:00.000Z'],
      ]),
      lastAttemptedAt: afterTick1,
    })

    // HEALTHY2 is now prioritized FIRST instead of being starved behind FAIL1/FAIL2 forever.
    expect(tick2.heldSymbols[0]).toBe('HEALTHY2')
  })

  it('rotates the starting tenant via startOffset under global saturation (501+ tenants)', () => {
    const tenants = Array.from({ length: 505 }, (_, index) => ({
      heldSymbols: [`T${String(index).padStart(3, '0')}`],
      watchedSymbols: [],
    }))

    const tick0 = planSymbols(tenants, { globalCap: 500, startOffset: 0 })
    const tick1 = planSymbols(tenants, { globalCap: 500, startOffset: 10 })

    expect(tick0.heldSymbols).toHaveLength(500)
    expect(tick0.deferredHeldCount).toBe(5)
    expect(tick0.heldSymbols).not.toContain('T504')

    expect(tick1.heldSymbols).toHaveLength(500)
    expect(tick1.deferredHeldCount).toBe(5)
    expect(tick1.heldSymbols).toContain('T504')
    expect(tick1.heldSymbols[0]).toBe('T010')
  })
})

describe('scheduleState persistence and pruning', () => {
  it('prunes entries older than 7 days, caps at 2000 entries, and skips unchanged writes', async () => {
    const { bucket, objects } = createFakeBucket()
    const now = new Date('2026-08-10T00:00:00.000Z')
    const expired = new Date(now.getTime() - SCHEDULE_ATTEMPTS_TTL_MS - 1000).toISOString()
    const fresh = new Date(now.getTime() - 60_000).toISOString()

    const initial = new Map<string, string>([
      ['OLD', expired],
      ['FRESH', fresh],
    ])
    const updated = updateScheduleAttempts(initial, ['NEW'], now)

    expect(updated.has('OLD')).toBe(false)
    expect(updated.get('FRESH')).toBe(fresh)
    expect(updated.get('NEW')).toBe(now.toISOString())

    const errors: string[] = []
    await keepScheduleAttempts(bucket, new Map(), updated, errors)
    expect(errors).toEqual([])
    expect(objects.has(SCHEDULE_ATTEMPTS_KEY)).toBe(true)

    const loaded = await settleScheduleAttempts(bucket, errors)
    expect(loaded).toEqual(updated)

    // Enforces MAX_SCHEDULE_ATTEMPTS cap keeping newest entries.
    const huge = new Map<string, string>(
      Array.from({ length: MAX_SCHEDULE_ATTEMPTS + 50 }, (_, index) => [
        `S${index}`,
        new Date(now.getTime() - (MAX_SCHEDULE_ATTEMPTS + 50 - index) * 1000).toISOString(),
      ]),
    )
    const capped = updateScheduleAttempts(huge, [], now)
    expect(capped.size).toBe(MAX_SCHEDULE_ATTEMPTS)
    expect(capped.has('S0')).toBe(false)
    expect(capped.has(`S${MAX_SCHEDULE_ATTEMPTS + 49}`)).toBe(true)
  })
})

describe('end-to-end watched symbol rotation across fleet ticks', () => {
  it('rotates 60 watch-only symbols across two fleet runs via state/schedule-attempts.json', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-08-01T00:00:00.000Z'))

    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        Response.json({
          chart: {
            result: [
              {
                meta: {
                  regularMarketPrice: 50,
                  currency: 'USD',
                  regularMarketTime: 1_785_542_400,
                },
              },
            ],
          },
        }),
      ),
    )

    const watched = Array.from({ length: 60 }, (_, index) => ({
      id: index + 1,
      owner: 1,
      quoteSymbol: `W${String(index).padStart(3, '0')}`,
    }))
    const bucket = createFakeBucket()
    let nextId = 1
    const cms: Pick<Fetcher, 'fetch'> = {
      fetch: (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input.toString())

        if (init?.method === 'POST' || init?.method === 'PATCH') {
          return Promise.resolve(
            Response.json({ doc: { id: nextId++, ...JSON.parse(String(init.body)) } }),
          )
        }

        if (url.pathname === '/api/user-settings') {
          return Promise.resolve(
            Response.json({
              docs: [
                {
                  id: 1,
                  owner: { id: 1, email: 'u1@example.invalid', status: 'active' },
                  baseCurrency: 'USD',
                  priceStaleAfterMinutes: 120,
                  fxStaleAfterHours: 36,
                  manualValueStaleAfterDays: 180,
                },
              ],
            }),
          )
        }

        if (url.pathname === '/api/research') {
          return Promise.resolve(Response.json({ docs: watched }))
        }

        if (url.pathname === MARKET_LATEST_PATH) {
          return Promise.resolve(Response.json({ prices: [], fxRates: [] }))
        }

        return Promise.resolve(Response.json({ docs: [] }))
      },
    }

    const env = {
      CMS: cms as Fetcher,
      OPS: bucket.bucket,
      EMAIL: createFakeMailer().binding,
      MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
      AGENT_API_KEY: 'agent-key',
      REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
    } as unknown as Env

    const run1 = await runRefresh(env, 'cron', 15_000)
    expect(run1.symbols).toHaveLength(50)
    expect(run1.symbols).toContain('W000')
    expect(run1.symbols).not.toContain('W050')
    expect(bucket.objects.has(SCHEDULE_ATTEMPTS_KEY)).toBe(true)

    vi.setSystemTime(Date.parse('2026-08-01T00:15:00.000Z'))
    const run2 = await runRefresh(env, 'cron', 15_000)
    expect(run2.symbols).toHaveLength(50)
    expect(run2.symbols.slice(0, 10)).toEqual([
      'W050',
      'W051',
      'W052',
      'W053',
      'W054',
      'W055',
      'W056',
      'W057',
      'W058',
      'W059',
    ])

    // Member runs must NOT read state/schedule-attempts.json since only fleet runs write it.
    const readKeys: string[] = []
    const baseGet = bucket.bucket.get.bind(bucket.bucket)
    const trackedBucket: R2Bucket = {
      ...bucket.bucket,
      get: (key: string) => {
        readKeys.push(key)

        return baseGet(key)
      },
    } as unknown as R2Bucket

    await runRefresh({ ...env, OPS: trackedBucket } as unknown as Env, 'member', 15_000, 1)
    expect(readKeys).not.toContain(SCHEDULE_ATTEMPTS_KEY)
  })
})
