import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  amsterdamRows,
  apple,
  appleRow,
  cash,
  fxRow,
  LAST_REFRESH,
  LAST_US_CLOSE,
  ledger,
  NOW,
  outOfHours,
  requestsTo,
  ronOnUsdRow,
  rowsOf,
  summaryOf,
  summaryResultOf,
} from './fakes/ledger'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

describe('a stored price from an earlier session', () => {
  it('values a US holding from its last stored close when newer rows crowd it off the page', async () => {
    const { summary } = await summaryOf(ledger(outOfHours))

    expect(summary['netWorth']).toBe(10_709.54)
    expect(summary['valuedCount']).toBe(2)
    expect(summary['unvaluedCount']).toBe(0)
    expect(summary['staleCount']).toBe(0)
    expect(summary['issues']).toEqual([])
  })

  it('carries the stored row unchanged, so pricedAt is honestly the prior session', async () => {
    const rows = await rowsOf(ledger(outOfHours))
    const held = rows.find((row) => row.id === apple.id)

    expect(held?.value).toBe(2709.54)
    expect(held?.nativeValue).toBe(3124.1)
    expect(held?.nativeCurrency).toBe('USD')
    expect(held?.unitPrice).toBe(312.41)
    expect(held?.pricedAt).toBe(LAST_US_CLOSE)
    expect(held?.priceCheckedAt).toBe(LAST_REFRESH)
    expect(held?.priceSource).toBe('yahoo')
    expect(held?.issues ?? []).toEqual([])
  })

  it('calls that close stale once no refresh has confirmed it within the threshold', async () => {
    const unconfirmed = { ...appleRow, checkedAt: '2026-08-07T10:15:00.000Z' }
    const rows = await rowsOf(ledger({ ...outOfHours, prices: [unconfirmed, ...amsterdamRows] }))
    const held = rows.find((row) => row.id === apple.id)

    expect(held?.pricedAt).toBe(LAST_US_CLOSE)
    expect(held?.priceCheckedAt).toBe('2026-08-07T10:15:00.000Z')
    expect(held?.issues).toEqual(['stale-price'])
  })

  it('reads every stored price and rate in one request, with no collection reads', async () => {
    const { cms } = await summaryOf(
      ledger({ ...outOfHours, prices: [{ ...appleRow, fetchedAt: NOW }, ...amsterdamRows] }),
    )

    expect(requestsTo(cms, MARKET_LATEST_PATH)).toHaveLength(1)
    expect(requestsTo(cms, MARKET_LATEST_PATH)[0]?.search.has('symbols')).toBe(false)
    expect(requestsTo(cms, '/api/prices')).toHaveLength(0)
    expect(requestsTo(cms, '/api/fx-rates')).toHaveLength(0)
  })
})

describe('a symbol the ledger has never priced', () => {
  it('reports missing-price', async () => {
    const { summary } = await summaryOf(ledger({ ...outOfHours, prices: amsterdamRows }))

    expect(summary['netWorth']).toBe(8000)
    expect(summary['valuedCount']).toBe(1)
    expect(summary['unvaluedCount']).toBe(1)
    expect(summary['issues']).toEqual(['missing-price'])
  })

  it('fails the call when the market read fails, rather than report a partial net worth', async () => {
    const failing = ledger(outOfHours)
    const answer = await summaryResultOf((call) =>
      call.path === MARKET_LATEST_PATH
        ? { status: 503, body: { errors: [{ message: 'unavailable' }] } }
        : failing(call),
    )

    expect(answer.isError).toBe(true)
  })
})

describe('a rate stored against another base still values a position', () => {
  it('values a RON position across a USD-based rate when no EUR/RON row is stored', async () => {
    const rows = await rowsOf(
      ledger({
        holdings: [apple, cash],
        prices: [{ ...appleRow, fetchedAt: NOW }],
        fxRates: [fxRow(98, 'USD', 'EUR', 0.867, NOW), ronOnUsdRow],
      }),
    )
    const held = rows.find((row) => row.id === cash.id)

    // 5,000 RON at 4.34 RON to the dollar, and 0.867 EUR to the dollar.
    expect(held?.value).toBeCloseTo(998.85, 2)
    expect(held?.fxBasis?.kind).toBe('cross')
    expect(held?.issues ?? []).not.toContain('missing-fx')
  })
})
