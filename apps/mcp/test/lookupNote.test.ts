import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  amsterdamRows,
  apple,
  appleRow,
  cash,
  crowdingUsdRows,
  holdingsOf,
  ledger,
  NOW,
  outOfHours,
  summaryOf,
} from './fakes/ledger'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

const refused = ledger({ ...outOfHours, refusePriceFollowUp: true })

describe('a refused follow-up is told apart from a ledger that holds no price', () => {
  it('names the symbol whose stored price could not be read, rather than staying silent', async () => {
    const { summary } = await summaryOf(refused)
    const note = summary['lookupNote']

    expect(note).toContain('AAPL')
    expect(note).toContain('refused')
    expect(note).toContain('not proof that no stored price exists')
    expect(summary['issues']).toEqual(['missing-price'])
  })

  it('says nothing when the ledger genuinely holds no row for the symbol', async () => {
    const { summary } = await summaryOf(ledger({ ...outOfHours, prices: amsterdamRows }))

    expect(summary['issues']).toEqual(['missing-price'])
    expect(summary['lookupNote']).toBeNull()
  })

  it('carries the same signal on list_holdings, beside the position it explains', async () => {
    const holdings = await holdingsOf(refused)

    expect(holdings.rows.find((row) => row.id === apple.id)?.issues).toEqual(['missing-price'])
    expect(holdings.lookupNote).toContain('AAPL')
  })

  it('names a refused FX follow-up as a rate, not as a price', async () => {
    const inPlayQuotes = 2
    const { summary } = await summaryOf(
      ledger({
        holdings: [apple, cash],
        prices: [{ ...appleRow, fetchedAt: NOW }],
        fxRates: crowdingUsdRows(inPlayQuotes),
        refuseFxFollowUp: true,
      }),
    )
    const note = summary['lookupNote']

    expect(note).toContain('EUR rate against RON')
    expect(note).toContain('missing-fx')
    expect(summary['issues']).toContain('missing-fx')
  })
})
