import type { LedgerUpsideBasis, NetWorthPrice } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { shapeResearchDetail } from '../app/lib/research-detail'
import { quoteSymbolsOf, shapeResearchList } from '../app/lib/research-list'

const NOW = new Date('2026-08-04T12:00:00.000Z')

const priced = (
  symbol: string,
  price: number,
  currency: string,
  fetchedAt: string,
  checkedAt = '2026-08-04T11:45:00.000Z',
): NetWorthPrice =>
  ({ symbol, price, currency, fetchedAt, checkedAt, source: 'yahoo' }) as unknown as NetWorthPrice

const note = (over: Record<string, unknown>) => ({
  id: 1,
  company: 'ASML Holding',
  ticker: 'ASML',
  status: 'researching',
  intrinsicValue: { valuePerShare: 1600, currency: 'EUR' },
  ...over,
})

const shape = (
  docs: readonly unknown[],
  prices: readonly [string, NetWorthPrice][],
  upsideBasis: LedgerUpsideBasis = 'point',
) =>
  shapeResearchList({
    researchBody: { docs },
    tagsBody: { docs: [] },
    prices: new Map(prices),
    params: new URLSearchParams(),
    staleAfterMinutes: 60,
    upsideBasis,
    now: NOW,
  })

const SCENARIOS = [
  { id: 'a', name: 'Bear', valuePerShare: 900, probabilityPct: 25 },
  { id: 'b', name: 'Base', valuePerShare: 1600, probabilityPct: 50 },
  { id: 'c', name: 'Bull', valuePerShare: 2100, probabilityPct: 25 },
]

const EUR_QUOTE: readonly [string, NetWorthPrice][] = [
  ['ASML.AS', priced('ASML.AS', 1200, 'EUR', '2026-08-04T11:30:00.000Z')],
]

describe('quoteSymbolsOf', () => {
  it('collects the quote symbols, not the tickers, once each', () => {
    const symbols = quoteSymbolsOf({
      docs: [
        { id: 1, ticker: 'ASML', quoteSymbol: 'ASML.AS' },
        { id: 2, ticker: 'BT', quoteSymbol: 'ASML.AS' },
        { id: 3, ticker: 'NOFEED' },
      ],
    })

    expect(symbols).toEqual(['ASML.AS'])
  })
})

describe('shapeResearchList', () => {
  it('prices an entry by its quote symbol and keeps the ticker for display', () => {
    const { entries } = shape(
      [note({ quoteSymbol: 'ASML.AS' })],
      [['ASML.AS', priced('ASML.AS', 1200, 'EUR', '2026-08-04T11:30:00.000Z')]],
    )

    expect(entries[0]?.ticker).toBe('ASML')
    expect(entries[0]?.lastPrice).toEqual({
      price: 1200,
      currency: 'EUR',
      fetchedAt: '2026-08-04T11:30:00.000Z',
      checkedAt: '2026-08-04T11:45:00.000Z',
      stale: false,
    })
    expect(entries[0]?.margin).toBeCloseTo(25)
  })

  it('leaves a note with no quote symbol unpriced even when the ticker has a quote', () => {
    const { entries } = shape(
      [note({ quoteSymbol: null })],
      [['ASML', priced('ASML', 1200, 'EUR', '2026-08-04T11:30:00.000Z')]],
    )

    expect(entries[0]?.lastPrice).toBeNull()
    expect(entries[0]?.margin).toBeNull()
  })

  it('withholds a margin when the quote is in another currency than the valuation', () => {
    const { entries } = shape(
      [note({ quoteSymbol: 'ASML.AS' })],
      [['ASML.AS', priced('ASML.AS', 1400, 'USD', '2026-08-04T11:30:00.000Z')]],
    )

    expect(entries[0]?.lastPrice?.currency).toBe('USD')
    expect(entries[0]?.margin).toBeNull()
  })

  it('flags a quote that no refresh has confirmed within the threshold as stale', () => {
    const { entries } = shape(
      [note({ quoteSymbol: 'ASML.AS' })],
      [
        [
          'ASML.AS',
          priced('ASML.AS', 1200, 'EUR', '2026-08-04T10:30:00.000Z', '2026-08-04T10:59:00.000Z'),
        ],
      ],
    )

    expect(entries[0]?.lastPrice?.stale).toBe(true)
  })

  it('does not flag the last close of a closed market once a refresh has confirmed it', () => {
    const { entries } = shape(
      [note({ quoteSymbol: 'ASML.AS' })],
      [
        [
          'ASML.AS',
          priced('ASML.AS', 1200, 'EUR', '2026-07-31T15:35:00.000Z', '2026-08-04T11:01:00.000Z'),
        ],
      ],
    )

    expect(entries[0]?.lastPrice?.stale).toBe(false)
    expect(entries[0]?.lastPrice?.fetchedAt).toBe('2026-07-31T15:35:00.000Z')
  })

  it('reads a timestamp that carries no milliseconds rather than comparing strings', () => {
    const { entries } = shape(
      [note({ quoteSymbol: 'ASML.AS' })],
      [['ASML.AS', priced('ASML.AS', 1200, 'EUR', '2026-08-04T11:30:00Z', '2026-08-04T11:30:00Z')]],
    )

    expect(entries[0]?.lastPrice?.stale).toBe(false)
  })

  it('measures against the point estimate while that is the chosen basis', () => {
    const { entries } = shape(
      [note({ quoteSymbol: 'ASML.AS', scenarios: SCENARIOS })],
      EUR_QUOTE,
      'point',
    )

    expect(entries[0]?.marginBasis).toBe('point')
    expect(entries[0]?.margin).toBeCloseTo(25)
  })

  it('measures against the expected value once the basis is EV', () => {
    const { entries } = shape(
      [note({ quoteSymbol: 'ASML.AS', scenarios: SCENARIOS })],
      EUR_QUOTE,
      'ev',
    )

    expect(entries[0]?.marginBasis).toBe('ev')
    expect(entries[0]?.margin).toBeCloseTo(((1550 - 1200) / 1550) * 100)
  })

  it('measures a note that carries scenarios and no point estimate', () => {
    const { entries } = shape(
      [
        note({
          quoteSymbol: 'ASML.AS',
          intrinsicValue: { valuePerShare: null, currency: 'EUR' },
          scenarios: SCENARIOS,
        }),
      ],
      EUR_QUOTE,
      'ev',
    )

    expect(entries[0]?.marginBasis).toBe('ev')
    expect(entries[0]?.margin).toBeCloseTo(((1550 - 1200) / 1550) * 100)
  })

  it('falls back to the point estimate for a note with no scenarios', () => {
    const { entries } = shape([note({ quoteSymbol: 'ASML.AS' })], EUR_QUOTE, 'ev')

    expect(entries[0]?.marginBasis).toBe('point')
    expect(entries[0]?.margin).toBeCloseTo(25)
  })

  it('falls back when the scenarios carry no values to weigh', () => {
    const { entries } = shape(
      [
        note({
          quoteSymbol: 'ASML.AS',
          scenarios: [{ id: 'a', name: 'Bear', probabilityPct: 40 }],
        }),
      ],
      EUR_QUOTE,
      'ev',
    )

    expect(entries[0]?.marginBasis).toBe('point')
    expect(entries[0]?.margin).toBeCloseTo(25)
  })

  it('sorts on whichever number the basis produced', () => {
    const docs = [
      note({ id: 1, company: 'ASML Holding', quoteSymbol: 'ASML.AS', scenarios: SCENARIOS }),
      note({ id: 2, company: 'Zeta', quoteSymbol: 'ASML.AS' }),
    ]
    const sorted = (upsideBasis: LedgerUpsideBasis) =>
      shapeResearchList({
        researchBody: { docs },
        tagsBody: { docs: [] },
        prices: new Map(EUR_QUOTE),
        params: new URLSearchParams({ sort: '-margin' }),
        staleAfterMinutes: 60,
        upsideBasis,
        now: NOW,
      }).entries.map((entry) => entry.company)

    expect(sorted('point')).toEqual(['ASML Holding', 'Zeta'])
    expect(sorted('ev')).toEqual(['Zeta', 'ASML Holding'])
  })

  it('keeps the quote symbol on the entry so the empty cell can say which one', () => {
    const { entries } = shape([note({ quoteSymbol: 'ASML.AS' })], [])

    expect(entries[0]?.quoteSymbol).toBe('ASML.AS')
    expect(entries[0]?.lastPrice).toBeNull()
  })
})

const ticks = (met: number, total: number) =>
  Array.from({ length: total }, (_, index) => ({
    key: `k${index}`,
    label: `Item ${index}`,
    checked: index < met,
  }))

const byChecklist = (docs: readonly unknown[]) =>
  shapeResearchList({
    researchBody: { docs },
    tagsBody: { docs: [] },
    prices: new Map(),
    params: new URLSearchParams({ sort: '-score' }),
    staleAfterMinutes: 60,
    upsideBasis: 'point',
    now: NOW,
  }).entries.map((entry) => entry.company)

describe('sorting by checklist', () => {
  it('ranks on the share met, not the raw count, now that totals differ', () => {
    const ranked = byChecklist([
      note({ id: 1, company: 'Nine of thirty', checklistItems: ticks(9, 30) }),
      note({ id: 2, company: 'Eight of eight', checklistItems: ticks(8, 8) }),
    ])

    expect(ranked).toEqual(['Eight of eight', 'Nine of thirty'])
  })

  it('puts the longer checklist first when two notes answer the same share', () => {
    const ranked = byChecklist([
      note({ id: 1, company: 'Three of three', checklistItems: ticks(3, 3) }),
      note({ id: 2, company: 'Twelve of twelve', checklistItems: ticks(12, 12) }),
    ])

    expect(ranked).toEqual(['Twelve of twelve', 'Three of three'])
  })

  it('sinks a note that answers nothing at all below one that answers something', () => {
    const ranked = byChecklist([
      note({ id: 1, company: 'Empty', checklistItems: [] }),
      note({ id: 2, company: 'One of eight', checklistItems: ticks(1, 8) }),
    ])

    expect(ranked).toEqual(['One of eight', 'Empty'])
  })
})

describe('the margin of safety on the list and on the note', () => {
  const doc = note({ quoteSymbol: 'ASML.AS', scenarios: SCENARIOS })
  const price = EUR_QUOTE[0]?.[1]

  it.each(['point', 'ev'] as const)('agree on the %s basis and name it', (basis) => {
    const [entry] = shape([doc], EUR_QUOTE, basis).entries
    const detail = shapeResearchDetail('1', doc, price, basis)

    expect(detail.margin).toBe(entry?.margin)
    expect(detail.upside.basis).toBe(basis)
    expect(entry?.marginBasis).toBe(basis)
  })

  it('falls back to the value per share on both when a note has no scenarios', () => {
    const plain = note({ quoteSymbol: 'ASML.AS' })
    const detail = shapeResearchDetail('1', plain, price, 'ev')

    expect(detail.upside).toEqual({ value: 1600, basis: 'point' })
    expect(shape([plain], EUR_QUOTE, 'ev').entries[0]?.margin).toBe(detail.margin)
  })
})
