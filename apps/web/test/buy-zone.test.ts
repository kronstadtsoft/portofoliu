import { effectiveValuation, type NetWorthPrice } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { type BuyZone, buyZoneGap, readBuyZone } from '../app/lib/buy-zone'
import { shapeResearchList } from '../app/lib/research-list'

const priced = (price: number, currency = 'EUR'): NetWorthPrice =>
  ({
    symbol: 'ASML.AS',
    price,
    currency,
    fetchedAt: '2026-08-04T11:30:00.000Z',
    checkedAt: '2026-08-04T11:30:00.000Z',
    source: 'yahoo',
  }) as unknown as NetWorthPrice

const zone = (over: Partial<BuyZone> = {}): BuyZone => ({
  low: 90,
  high: 110,
  currency: 'EUR',
  rationaleNote: null,
  stamp: null,
  stale: false,
  ...over,
})

describe('readBuyZone', () => {
  it('reads the edges, the stamp and the machine-written staleness', () => {
    const read = readBuyZone({
      low: 90,
      high: 110,
      currency: 'EUR',
      rationaleNote: 'Two thirds of the base case.',
      derivedFromValue: { value: 135, basis: 'ev' },
      stale: true,
    })

    expect(read).toEqual({
      low: 90,
      high: 110,
      currency: 'EUR',
      rationaleNote: 'Two thirds of the base case.',
      stamp: { value: 135, basis: 'ev' },
      stale: true,
    })
  })

  it('reads no zone at all when neither edge is written', () => {
    expect(readBuyZone({ currency: 'EUR', rationaleNote: 'Someday.' })).toBeNull()
    expect(readBuyZone(null)).toBeNull()
  })

  it('drops a stamp that carries no value', () => {
    expect(readBuyZone({ low: 90, derivedFromValue: { basis: 'ev' } })?.stamp).toBeNull()
  })
})

describe('buyZoneGap', () => {
  it('measures a price below the zone against the low edge, as a positive', () => {
    expect(buyZoneGap(priced(81), zone())).toEqual({ inside: false, pct: 10 })
  })

  it('measures a price above the zone against the high edge, as a negative', () => {
    expect(buyZoneGap(priced(121), zone())).toEqual({ inside: false, pct: -10 })
  })

  it('reports a price between the edges as inside the zone', () => {
    expect(buyZoneGap(priced(100), zone())).toEqual({ inside: true, pct: 0 })
  })

  it('counts a price sitting exactly on either edge as inside', () => {
    expect(buyZoneGap(priced(90), zone())).toEqual({ inside: true, pct: 0 })
    expect(buyZoneGap(priced(110), zone())).toEqual({ inside: true, pct: 0 })
  })

  it('treats a zone with only a low edge as open above it', () => {
    const open = zone({ high: null })

    expect(buyZoneGap(priced(400), open)).toEqual({ inside: true, pct: 0 })
    expect(buyZoneGap(priced(81), open)).toEqual({ inside: false, pct: 10 })
  })

  it('treats a zone with only a high edge as open below it', () => {
    const open = zone({ low: null })

    expect(buyZoneGap(priced(1), open)).toEqual({ inside: true, pct: 0 })
    expect(buyZoneGap(priced(121), open)).toEqual({ inside: false, pct: -10 })
  })

  it('withholds a distance when the quote is in another currency than the zone', () => {
    expect(buyZoneGap(priced(100, 'USD'), zone())).toBeNull()
    expect(buyZoneGap(priced(100), zone({ currency: null }))).toBeNull()
  })

  it('withholds a distance when there is no zone or no quote yet', () => {
    expect(buyZoneGap(priced(100), null)).toBeNull()
    expect(buyZoneGap(undefined, zone())).toBeNull()
  })

  it('withholds a distance from an edge that cannot be divided by', () => {
    expect(buyZoneGap(priced(100), zone({ low: -10, high: 0 }))).toBeNull()
  })
})

describe('effectiveValuation', () => {
  it('prefers the point value per share, the way the CMS hook does', () => {
    expect(
      effectiveValuation({
        intrinsicValue: { valuePerShare: 150, currency: 'EUR' },
        scenarios: [{ name: 'Base', valuePerShare: 200, probabilityPct: 100 }],
      }),
    ).toEqual({ value: 150, basis: 'point' })
  })

  it('falls back to the probability-weighted scenario value', () => {
    expect(
      effectiveValuation({
        scenarios: [
          { name: 'Bear', valuePerShare: 100, probabilityPct: 50 },
          { name: 'Bull', valuePerShare: 200, probabilityPct: 50 },
        ],
      }),
    ).toEqual({ value: 150, basis: 'ev' })
  })

  it('normalises by the probabilities written, not by 100', () => {
    expect(
      effectiveValuation({
        scenarios: [
          { name: 'Bear', valuePerShare: 100, probabilityPct: 25 },
          { name: 'Bull', valuePerShare: 200, probabilityPct: 25 },
        ],
      }),
    ).toEqual({ value: 150, basis: 'ev' })
  })

  it('leaves unvalued scenarios out of the weighting', () => {
    expect(
      effectiveValuation({
        scenarios: [
          { name: 'Base', valuePerShare: 120, probabilityPct: 60 },
          { name: 'Unwritten', valuePerShare: null, probabilityPct: 40 },
        ],
      }),
    ).toEqual({ value: 120, basis: 'ev' })
  })

  it('finds no valuation to stamp when there is neither a value nor a weight', () => {
    expect(effectiveValuation({})).toBeNull()
    expect(effectiveValuation({ intrinsicValue: { currency: 'EUR' }, scenarios: [] })).toBeNull()
    expect(
      effectiveValuation({ scenarios: [{ name: 'Base', valuePerShare: 100, probabilityPct: 0 }] }),
    ).toBeNull()
  })
})

const NOW = new Date('2026-08-04T12:00:00.000Z')

const QUOTE: readonly [string, NetWorthPrice][] = [['ASML.AS', priced(1200)]]

const note = (over: Record<string, unknown>) => ({
  id: 1,
  company: 'ASML Holding',
  quoteSymbol: 'ASML.AS',
  status: 'researching',
  intrinsicValue: { valuePerShare: 1600, currency: 'EUR' },
  ...over,
})

const ledger = (docs: readonly unknown[], sort: string) =>
  shapeResearchList({
    researchBody: { docs },
    tagsBody: { docs: [] },
    prices: new Map(QUOTE),
    params: new URLSearchParams(sort === '' ? {} : { sort }),
    staleAfterMinutes: 60,
    upsideBasis: 'point',
    now: NOW,
  }).entries

describe('the buy zone column', () => {
  it('measures the quote against a zone it shares a currency with', () => {
    const entries = ledger([note({ buyZone: { low: 1000, high: 1100, currency: 'EUR' } })], '')

    expect(entries[0]?.zone?.inside).toBe(false)
    expect(entries[0]?.zone?.pct).toBeCloseTo(((1100 - 1200) / 1100) * 100)
  })

  it('reads a quote under the zone as a positive, the way the margin column does', () => {
    const entries = ledger([note({ buyZone: { low: 1500, high: 1600, currency: 'EUR' } })], '')

    expect(entries[0]?.zone?.pct).toBeCloseTo(((1500 - 1200) / 1500) * 100)
    expect(Math.sign(entries[0]?.zone?.pct ?? 0)).toBe(Math.sign(entries[0]?.margin ?? 0))
  })

  it('leaves the column blank for a note that carries no zone', () => {
    expect(ledger([note({})], '')[0]?.zone).toBeNull()
  })

  it('sorts the notes furthest below their zone to the top and sinks the ones with none', () => {
    const ranked = ledger(
      [
        note({ id: 1, company: 'Blank' }),
        note({ id: 2, company: 'Nearly', buyZone: { low: 1300, high: 1400, currency: 'EUR' } }),
        note({ id: 3, company: 'Deepest', buyZone: { low: 2000, high: 2100, currency: 'EUR' } }),
        note({ id: 4, company: 'Above', buyZone: { low: 800, high: 1000, currency: 'EUR' } }),
      ],
      '-zone',
    ).map((entry) => entry.company)

    expect(ranked).toEqual(['Deepest', 'Nearly', 'Above', 'Blank'])
  })
})
