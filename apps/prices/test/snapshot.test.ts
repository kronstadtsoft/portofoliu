import {
  computeNetWorth,
  type HoldingLifecycle,
  type NetWorthBreakdown,
  type NetWorthPrice,
} from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { upsertSnapshot } from '../src/snapshot'
import { fakeCms, OWNER, SNAPSHOT_DATE, storedSnapshot } from './fakes/cms'
import { holding, input, price } from './fakes/networth'

const AT = new Date('2026-08-01T01:00:00.000Z')

const breakdownWith = (unvaluedCount: number, valuedCount = 3): NetWorthBreakdown => ({
  baseCurrency: 'EUR',
  asOf: AT.toISOString(),
  grossAssets: 1000,
  totalLiabilities: 0,
  netWorth: 1000,
  byKind: [],
  holdings: [],
  valuedCount,
  unvaluedCount,
  staleCount: 0,
  issues: [],
  stale: false,
})

const SYMBOLS = ['AAA', 'BBB', 'CCC'] as const

const THREE_PRICES = SYMBOLS.map((symbol) => price(symbol, 10, 'EUR'))

const valuationOf = (
  prices: readonly NetWorthPrice[],
  lifecycles: Partial<Record<string, HoldingLifecycle>> = {},
): NetWorthBreakdown =>
  computeNetWorth(
    input({
      holdings: SYMBOLS.map((symbol, index) =>
        holding({ id: index + 1, symbol, lifecycle: lifecycles[symbol] ?? 'active' }),
      ),
      prices,
    }),
  )

describe('upsertSnapshot', () => {
  it('creates the row when the day has none', async () => {
    const cms = fakeCms()
    const errors: string[] = []
    const result = await upsertSnapshot(
      cms.client,
      OWNER,
      breakdownWith(0),
      SNAPSHOT_DATE,
      AT,
      errors,
    )

    expect(result.action).toBe('created')
    expect(cms.created[0]?.valuedCount).toBe(3)
    expect(cms.created[0]?.unvaluedCount).toBe(0)
    expect(errors).toEqual([])
  })

  it('updates the row when the run is at least as complete', async () => {
    const cms = fakeCms({
      snapshot: storedSnapshot({ totalValue: 900, valuedCount: 2, unvaluedCount: 1 }),
    })
    const errors: string[] = []
    const result = await upsertSnapshot(
      cms.client,
      OWNER,
      breakdownWith(1),
      SNAPSHOT_DATE,
      AT,
      errors,
    )

    expect(result.action).toBe('updated')
    expect(cms.patched[0]?.id).toBe(5)
    expect(cms.patched.at(0)?.input.unvaluedCount).toBe(1)
  })

  it('writes the more degraded run rather than freezing the day, and logs that it did', async () => {
    const cms = fakeCms({ snapshot: storedSnapshot() })
    const errors: string[] = []
    const result = await upsertSnapshot(
      cms.client,
      OWNER,
      breakdownWith(2),
      SNAPSHOT_DATE,
      AT,
      errors,
    )

    expect(result.action).toBe('updated')
    expect(cms.patched).toHaveLength(1)
    expect(cms.patched.at(0)?.input.unvaluedCount).toBe(2)
    expect(errors).toEqual([])
    expect(result.log?.message).toContain('2 unvalued holdings')
  })

  it('keeps the stored row when this run could not read prices it had, and logs that it did', async () => {
    const cms = fakeCms({ snapshot: storedSnapshot({ valuedCount: 3, unvaluedCount: 0 }) })
    const errors: string[] = []
    const result = await upsertSnapshot(
      cms.client,
      OWNER,
      valuationOf([price('AAA', 10, 'EUR')]),
      SNAPSHOT_DATE,
      AT,
      errors,
    )

    expect(result.action).toBe('kept-stored')
    expect(cms.patched).toHaveLength(0)
    expect(errors).toEqual([])
    expect(result.log?.message).toBe(
      'kept the stored snapshot valuing 3 holdings; this run valued 1 and left 2 unvalued',
    )
  })

  it('writes a holding the member marked delisted, which no read can bring back', async () => {
    const cms = fakeCms({ snapshot: storedSnapshot({ valuedCount: 3, unvaluedCount: 0 }) })
    const result = await upsertSnapshot(
      cms.client,
      OWNER,
      valuationOf(THREE_PRICES, { BBB: 'delisted' }),
      SNAPSHOT_DATE,
      AT,
      [],
    )

    expect(result.action).toBe('updated')
    expect(cms.patched.at(0)?.input.unvaluedCount).toBe(1)
  })

  it('writes a run that values fewer holdings without leaving more unvalued', async () => {
    const cms = fakeCms({ snapshot: storedSnapshot({ valuedCount: 3, unvaluedCount: 0 }) })
    const result = await upsertSnapshot(
      cms.client,
      OWNER,
      breakdownWith(0, 2),
      SNAPSHOT_DATE,
      AT,
      [],
    )

    expect(result.action).toBe('updated')
    expect(cms.patched.at(0)?.input.valuedCount).toBe(2)
  })

  it('still writes when the stored row predates the counts', async () => {
    const cms = fakeCms({ snapshot: storedSnapshot({ valuedCount: null, unvaluedCount: null }) })
    const errors: string[] = []
    const result = await upsertSnapshot(
      cms.client,
      OWNER,
      breakdownWith(2),
      SNAPSHOT_DATE,
      AT,
      errors,
    )

    expect(result.action).toBe('updated')
    expect(cms.patched).toHaveLength(1)
  })

  it('retries once by re-reading and patching when the insert loses a race', async () => {
    const cms = fakeCms({
      failCreateSnapshot: 1,
      appearsAfterFailedCreate: storedSnapshot({ id: 99, totalValue: 1000 }),
    })
    const errors: string[] = []
    const result = await upsertSnapshot(
      cms.client,
      OWNER,
      breakdownWith(0),
      SNAPSHOT_DATE,
      AT,
      errors,
    )

    expect(result.action).toBe('updated')
    expect(cms.patched[0]?.id).toBe(99)
    expect(errors).toEqual([])
  })

  it('reports a failure that survives the retry', async () => {
    const cms = fakeCms({ failCreateSnapshot: 2 })
    const errors: string[] = []
    const result = await upsertSnapshot(
      cms.client,
      OWNER,
      breakdownWith(0),
      SNAPSHOT_DATE,
      AT,
      errors,
    )

    expect(result.action).toBe('failed')
    expect(errors[0]).toContain('snapshot upsert for')
  })
})
