import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  AMSTERDAM_ROWS,
  amsterdamRow,
  amsterdamRows,
  apple,
  appleRow,
  asml,
  cash,
  crowdingUsdRows,
  followUps,
  LAST_REFRESH,
  LAST_US_CLOSE,
  ledger,
  NOW,
  outOfHours,
  requestsTo,
  ronOnUsdRow,
  ronRow,
  rowsOf,
  type Summary,
  summaryOf,
  summaryResultOf,
  usdRow,
} from './fakes/ledger'
import { jsonOf } from './fakes/server'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

describe('a stored price the batched page could not answer', () => {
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
    expect(held?.issues).toEqual([])
  })

  it('calls that close stale once no refresh has confirmed it within the threshold', async () => {
    const unconfirmed = { ...appleRow, checkedAt: '2026-08-07T10:15:00.000Z' }
    const rows = await rowsOf(ledger({ ...outOfHours, prices: [unconfirmed, ...amsterdamRows] }))
    const held = rows.find((row) => row.id === apple.id)

    expect(held?.pricedAt).toBe(LAST_US_CLOSE)
    expect(held?.priceCheckedAt).toBe('2026-08-07T10:15:00.000Z')
    expect(held?.issues).toEqual(['stale-price'])
  })

  it('spends one prices request when the batched page answers every symbol', async () => {
    const { cms } = await summaryOf(
      ledger({ ...outOfHours, prices: [{ ...appleRow, fetchedAt: NOW }, ...amsterdamRows] }),
    )

    expect(requestsTo(cms, '/api/prices')).toHaveLength(1)
  })
})

describe('a symbol the ledger has never priced', () => {
  it('reports missing-price without chasing a page that provably held every row', async () => {
    const { cms, summary } = await summaryOf(ledger({ ...outOfHours, prices: amsterdamRows }))

    expect(summary['netWorth']).toBe(8000)
    expect(summary['valuedCount']).toBe(1)
    expect(summary['unvaluedCount']).toBe(1)
    expect(summary['issues']).toEqual(['missing-price'])
    expect(followUps(cms, '/api/prices', 'symbol')).toHaveLength(0)
  })

  it('reports missing-price when a truncated page sends the follow-up away empty', async () => {
    const crowded = [...amsterdamRows, amsterdamRow(AMSTERDAM_ROWS)]
    const { cms, summary } = await summaryOf(ledger({ ...outOfHours, prices: crowded }))

    expect(followUps(cms, '/api/prices', 'symbol')).toHaveLength(1)
    expect(summary['unvaluedCount']).toBe(1)
    expect(summary['issues']).toEqual(['missing-price'])
  })

  it('degrades one refused follow-up to missing-price rather than failing the whole call', async () => {
    const answer = await summaryResultOf(ledger({ ...outOfHours, refusePriceFollowUp: true }))
    const summary = jsonOf(answer) as Summary

    expect(answer.isError).toBeUndefined()
    expect(summary['netWorth']).toBe(8000)
    expect(summary['unvaluedCount']).toBe(1)
    expect(summary['issues']).toEqual(['missing-price'])
  })
})

describe('the FX read asks only for what the portfolio can consume', () => {
  it('names the currencies actually in play, not the whole enum', async () => {
    const { cms } = await summaryOf(ledger(outOfHours))
    const [batched] = requestsTo(cms, '/api/fx-rates')

    expect(requestsTo(cms, '/api/fx-rates')).toHaveLength(1)
    expect(batched?.search.get('where[quote][in]')).toBe('USD')
  })

  it('spends no FX request at all when every position is already in the base currency', async () => {
    const { cms, summary } = await summaryOf(
      ledger({ holdings: [asml], prices: amsterdamRows, fxRates: [usdRow, ronRow] }),
    )

    expect(summary['netWorth']).toBe(8000)
    expect(requestsTo(cms, '/api/fx-rates')).toHaveLength(0)
  })

  it('recovers an in-play rate whose row has fallen off the batched page', async () => {
    const inPlayQuotes = 2
    const crowded = ledger({
      holdings: [apple, cash],
      prices: [{ ...appleRow, fetchedAt: NOW }],
      fxRates: [...crowdingUsdRows(inPlayQuotes), ronRow, ronOnUsdRow],
    })
    const { cms } = await summaryOf(crowded)
    const [recovery] = followUps(cms, '/api/fx-rates', 'quote')
    const rows = await rowsOf(crowded)

    expect(recovery?.search.get('where[quote][equals]')).toBe('RON')
    expect(recovery?.search.get('where[base][equals]')).toBe('EUR')
    expect(rows.find((row) => row.id === cash.id)?.value).toBe(1000)
    expect(rows.find((row) => row.id === cash.id)?.issues).not.toContain('missing-fx')
  })
})
