import { computeNetWorth, type HoldingKind, type NetWorthHolding } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import type { HoldingGroupView } from '../app/components/holdings-ledger'
import type { AccountDoc, HoldingDoc } from '../app/lib/cms-docs.server'
import { formatWeight } from '../app/lib/formats'
import { type GroupMode, shapeHoldings } from '../app/lib/holdings-data'
import type { Portfolio } from '../app/lib/portfolio.server'

const NOW = new Date('2026-08-12T09:00:00.000Z')

const BANK: AccountDoc = {
  id: 1,
  name: 'Bank',
  institution: null,
  type: 'bank',
  currency: 'EUR',
  archived: false,
  updatedAt: null,
}

const BROKER: AccountDoc = {
  id: 2,
  name: 'Broker',
  institution: null,
  type: 'broker',
  currency: 'EUR',
  archived: false,
  updatedAt: null,
}

interface Seed {
  readonly id: number
  readonly kind: HoldingKind
  readonly accountId: number | null
  readonly amount: number
}

const holdingOf = (seed: Seed): HoldingDoc => ({
  id: seed.id,
  name: `holding ${seed.id}`,
  accountId: seed.accountId,
  kind: seed.kind,
  valuation: 'manual',
  lifecycle: 'active',
  symbol: null,
  unitMultiplier: 1,
  quantity: 1,
  costBasis: null,
  manualValue: { amount: seed.amount, currency: 'EUR' },
  manualValueAsOf: NOW.toISOString(),
  closedAt: null,
  createdAt: null,
  updatedAt: null,
  splitDecisions: {},
  splitRatios: {},
  sectors: null,
  countries: null,
  dividendSkipped: null,
})

const toNetWorth = (seed: Seed): NetWorthHolding => ({
  id: seed.id,
  name: `holding ${seed.id}`,
  kind: seed.kind,
  valuation: 'manual',
  accountId: seed.accountId,
  symbol: null,
  quantity: 1,
  unitMultiplier: 1,
  manualValue: { amount: seed.amount, currency: 'EUR', asOf: NOW.toISOString() },
  closedAt: null,
  lifecycle: 'active',
})

const portfolioOf = (seeds: readonly Seed[]): Portfolio => ({
  holdings: seeds.map(holdingOf),
  accounts: [BANK, BROKER],
  snapshots: [],
  timeZone: 'UTC',
  splits: new Map(),
  dividends: new Map(),
  targets: null,
  previousClose: null,
  fxRates: [],
  breakdown: computeNetWorth({
    baseCurrency: 'EUR',
    holdings: seeds.map(toNetWorth),
    prices: [],
    fxRates: [],
    thresholds: {
      priceStaleAfterMinutes: 120,
      fxStaleAfterHours: 36,
      manualValueStaleAfterDays: 180,
    },
    asOf: NOW,
  }),
})

const LEDGER: readonly Seed[] = [
  { id: 1, kind: 'stock', accountId: BROKER.id, amount: 1250.55 },
  { id: 2, kind: 'gold', accountId: BROKER.id, amount: 820.2 },
  { id: 3, kind: 'cash', accountId: BANK.id, amount: 3429.25 },
  { id: 4, kind: 'liability', accountId: BANK.id, amount: 1200.4 },
]

const NET_WORTH = 4299.6

const shaped = (mode: GroupMode, seeds: readonly Seed[] = LEDGER) =>
  shapeHoldings(portfolioOf(seeds), mode)

const groupTitled = (groups: readonly HoldingGroupView[], title: string): HoldingGroupView => {
  const found = groups.find((group) => group.title === title)
  if (found === undefined) {
    throw new Error(`no ${title} group in ${groups.map((group) => group.title).join(', ')}`)
  }
  return found
}

const contributions = (groups: readonly HoldingGroupView[]): number =>
  groups.reduce((total, group) => total + group.subtotal, 0)

describe('the holdings page adds up once a liability is in the ledger', () => {
  for (const mode of ['account', 'category'] as const) {
    it(`sums its group subtotals to the page total, grouped by ${mode}`, () => {
      const view = shaped(mode)

      expect(view.total).toBeCloseTo(NET_WORTH, 2)
      expect(contributions(view.groups) + view.archivedTotal).toBeCloseTo(view.total, 2)
    })
  }

  it('subtracts a loan from the account it sits in rather than adding it', () => {
    const bank = groupTitled(shaped('account').groups, 'Bank')

    expect(bank.gross).toBeCloseTo(3429.25, 2)
    expect(bank.owed).toBeCloseTo(1200.4, 2)
    expect(bank.subtotal).toBeCloseTo(2228.85, 2)
  })

  it('gives the liability category a negative contribution and a positive balance owed', () => {
    const liability = groupTitled(shaped('category').groups, 'Liability')

    expect(liability.gross).toBe(0)
    expect(liability.owed).toBeCloseTo(1200.4, 2)
    expect(liability.subtotal).toBeCloseTo(-1200.4, 2)
  })
})

describe('a group states weights against what it owns', () => {
  it('divides by gross assets, so a debt cannot push a share over 100%', () => {
    const bank = groupTitled(shaped('account').groups, 'Bank')
    const cash = bank.rows.find((row) => !row.owed)

    expect(formatWeight(cash?.value ?? null, bank.gross)).toBe('100.0%')
    expect(formatWeight(cash?.value ?? null, bank.subtotal)).not.toBe('100.0%')
  })

  it('sorts what is owed after what is owned, however large the balance', () => {
    const heavy = groupTitled(
      shaped('account', [
        { id: 3, kind: 'cash', accountId: BANK.id, amount: 100 },
        { id: 4, kind: 'liability', accountId: BANK.id, amount: 90_000 },
      ]).groups,
      'Bank',
    )

    expect(heavy.rows.map((row) => row.owed)).toEqual([false, true])
    expect(heavy.subtotal).toBeCloseTo(-89_900, 2)
  })
})

describe('an all-liability ledger', () => {
  it('reports a negative total without inventing a share to divide by', () => {
    const view = shaped('category', [{ id: 4, kind: 'liability', accountId: null, amount: 60_000 }])
    const liability = groupTitled(view.groups, 'Liability')

    expect(view.total).toBeCloseTo(-60_000, 2)
    expect(liability.gross).toBe(0)
    expect(contributions(view.groups)).toBeCloseTo(view.total, 2)
  })
})

const QUOTED: HoldingDoc = {
  id: 9,
  name: 'Apple',
  accountId: BROKER.id,
  kind: 'stock',
  valuation: 'price-feed',
  lifecycle: 'active',
  symbol: 'AAPL',
  unitMultiplier: 1,
  quantity: 10,
  costBasis: null,
  manualValue: null,
  manualValueAsOf: null,
  closedAt: null,
  createdAt: null,
  updatedAt: null,
  splitDecisions: {},
  splitRatios: {},
  sectors: null,
  countries: null,
  dividendSkipped: null,
}

const quotedRow = (checkedAt: string) => {
  const portfolio: Portfolio = {
    holdings: [QUOTED],
    accounts: [BANK, BROKER],
    snapshots: [],
    timeZone: 'UTC',
    splits: new Map(),
    dividends: new Map(),
    targets: null,
    previousClose: null,
    fxRates: [],
    breakdown: computeNetWorth({
      baseCurrency: 'EUR',
      holdings: [
        {
          id: QUOTED.id,
          name: QUOTED.name,
          kind: QUOTED.kind,
          valuation: QUOTED.valuation,
          accountId: QUOTED.accountId,
          symbol: QUOTED.symbol,
          quantity: QUOTED.quantity,
          unitMultiplier: QUOTED.unitMultiplier,
          manualValue: null,
          closedAt: null,
          lifecycle: QUOTED.lifecycle,
        },
      ],
      prices: [
        {
          symbol: 'AAPL',
          price: 250,
          currency: 'EUR',
          fetchedAt: '2026-08-11T15:30:00.000Z',
          checkedAt,
          source: 'yahoo',
        },
      ],
      fxRates: [],
      thresholds: {
        priceStaleAfterMinutes: 120,
        fxStaleAfterHours: 36,
        manualValueStaleAfterDays: 180,
      },
      asOf: NOW,
    }),
  }
  return shapeHoldings(portfolio, 'account').groups[0]?.rows[0]
}

describe('the stale flag on the holdings page', () => {
  it('stays off for last night’s close once a refresh has confirmed it this morning', () => {
    const row = quotedRow('2026-08-12T08:45:00.000Z')

    expect(row?.staleSince).toBeNull()
    expect(row?.flags).toEqual([])
  })

  it('is dated by the last confirmation, not by the trade, once that is too old', () => {
    const row = quotedRow('2026-08-12T06:00:00.000Z')

    expect(row?.staleSince?.stamp).toMatch(/12 Aug, 06:00$/)
    expect(row?.staleSince?.day).toMatch(/^Wed,? 12 Aug$/)
    expect(row?.staleDetails).toHaveLength(1)
    expect(row?.staleDetails?.[0]?.kind).toBe('price')
    expect(row?.flags).toEqual([])
  })

  it('distinguishes stale FX and stale price with separate timestamps instead of dropping FX timestamps', () => {
    const portfolio: Portfolio = {
      holdings: [QUOTED],
      accounts: [BANK, BROKER],
      snapshots: [],
      timeZone: 'UTC',
      splits: new Map(),
      dividends: new Map(),
      targets: null,
      previousClose: null,
      fxRates: [],
      breakdown: computeNetWorth({
        baseCurrency: 'EUR',
        holdings: [
          {
            id: QUOTED.id,
            name: QUOTED.name,
            kind: QUOTED.kind,
            valuation: QUOTED.valuation,
            accountId: QUOTED.accountId,
            symbol: QUOTED.symbol,
            quantity: QUOTED.quantity,
            unitMultiplier: QUOTED.unitMultiplier,
            manualValue: null,
            closedAt: null,
            lifecycle: QUOTED.lifecycle,
          },
        ],
        prices: [
          {
            symbol: 'AAPL',
            price: 250,
            currency: 'USD',
            fetchedAt: '2026-08-11T15:30:00.000Z',
            checkedAt: '2026-08-12T06:00:00.000Z',
            source: 'yahoo',
          },
        ],
        fxRates: [
          {
            base: 'USD',
            quote: 'EUR',
            rate: 0.9,
            fetchedAt: '2026-08-09T12:00:00.000Z',
            checkedAt: '2026-08-10T10:00:00.000Z',
          },
        ],
        thresholds: {
          priceStaleAfterMinutes: 120,
          fxStaleAfterHours: 36,
          manualValueStaleAfterDays: 180,
        },
        asOf: NOW,
      }),
    }
    const row = shapeHoldings(portfolio, 'account').groups[0]?.rows[0]

    expect(row?.staleSince?.stamp).toMatch(/10 Aug, 10:00$/)
    expect(row?.staleDetails?.map((detail) => detail.kind)).toEqual(['price', 'fx'])
    expect(row?.staleDetails?.[0]?.since.stamp).toMatch(/12 Aug, 06:00$/)
    expect(row?.staleDetails?.[1]?.since.stamp).toMatch(/10 Aug, 10:00$/)
    expect(row?.flags).toEqual([])
  })

  it('surfaces a stale manual value with the date it was last entered', () => {
    const staleDate = '2025-12-01T00:00:00.000Z'
    const manualHolding: HoldingDoc = {
      ...holdingOf({ id: 40, kind: 'real-estate', accountId: null, amount: 250_000 }),
      manualValueAsOf: staleDate,
    }
    const portfolio: Portfolio = {
      holdings: [manualHolding],
      accounts: [BANK, BROKER],
      snapshots: [],
      timeZone: 'UTC',
      splits: new Map(),
      dividends: new Map(),
      targets: null,
      previousClose: null,
      fxRates: [],
      breakdown: computeNetWorth({
        baseCurrency: 'EUR',
        holdings: [
          {
            ...toNetWorth({ id: 40, kind: 'real-estate', accountId: null, amount: 250_000 }),
            manualValue: { amount: 250_000, currency: 'EUR', asOf: staleDate },
          },
        ],
        prices: [],
        fxRates: [],
        thresholds: {
          priceStaleAfterMinutes: 120,
          fxStaleAfterHours: 36,
          manualValueStaleAfterDays: 180,
        },
        asOf: NOW,
      }),
    }
    const row = shapeHoldings(portfolio, 'account').groups[0]?.rows[0]

    expect(row?.staleSince).not.toBeNull()
    expect(row?.staleDetails).toEqual([
      {
        kind: 'manual',
        since: { at: '2025-12-01T00:00:00.000Z', stamp: '1 Dec 2025', day: '1 Dec 2025' },
      },
    ])
    expect(row?.flags).toEqual([])
  })
})

const AT = '2026-08-12T08:45:00.000Z'

interface Bought {
  readonly id: number
  readonly symbol: string
  readonly currency: 'EUR' | 'USD'
  readonly price: number
  readonly cost: { amount: number; currency: 'EUR' | 'USD' | 'RON' } | null
  readonly answered?: boolean
}

const SPLIT_AT = '2026-06-10T13:30:00.000Z'

/** Ten units each, priced by feed in EUR base, with one dollar worth 0.9 euro today. */
const gainView = (bought: readonly Bought[], splits: Portfolio['splits'] = new Map()) => {
  const holdings = bought.map(
    (entry): HoldingDoc => ({
      ...QUOTED,
      id: entry.id,
      name: entry.symbol,
      symbol: entry.symbol,
      costBasis: entry.cost,
      createdAt: '2026-01-05T09:00:00.000Z',
      ...(entry.answered ? { splitDecisions: { [SPLIT_AT]: 'kept' as const } } : {}),
    }),
  )
  return shapeHoldings(
    {
      holdings,
      accounts: [BANK, BROKER],
      snapshots: [],
      timeZone: 'UTC',
      splits,
      dividends: new Map(),
      targets: null,
      previousClose: null,
      fxRates: [],
      breakdown: computeNetWorth({
        baseCurrency: 'EUR',
        holdings: holdings.map((holding) => ({
          id: holding.id,
          name: holding.name,
          kind: holding.kind,
          valuation: holding.valuation,
          accountId: holding.accountId,
          symbol: holding.symbol,
          quantity: holding.quantity,
          unitMultiplier: 1,
          manualValue: null,
          closedAt: null,
          createdAt: null,
          updatedAt: null,
          splitDecisions: {},
          splitRatios: {},
          sectors: null,
          countries: null,
          dividendSkipped: null,
          lifecycle: 'active',
        })),
        prices: bought.map((entry) => ({
          symbol: entry.symbol,
          price: entry.price,
          currency: entry.currency,
          fetchedAt: AT,
          checkedAt: AT,
          source: 'yahoo',
        })),
        fxRates: [{ base: 'USD', quote: 'EUR', rate: 0.9, fetchedAt: AT, checkedAt: AT }],
        thresholds: {
          priceStaleAfterMinutes: 120,
          fxStaleAfterHours: 36,
          manualValueStaleAfterDays: 180,
        },
        asOf: NOW,
      }),
    },
    'account',
  )
}

const rowNamed = (view: ReturnType<typeof gainView>, name: string) =>
  view.groups.flatMap((group) => group.rows).find((row) => row.name === name)

describe('gain on cost', () => {
  it('compares a dollar holding with a dollar cost in dollars, needing no rate of the past', () => {
    const view = gainView([
      {
        id: 21,
        symbol: 'AAA',
        currency: 'USD',
        price: 120,
        cost: { amount: 1000, currency: 'USD' },
      },
    ])
    const row = rowNamed(view, 'AAA')

    expect(row?.gain).toEqual({ amount: 200, currency: 'USD', pct: 20 })
    expect(view.gain?.amount).toBeCloseTo(180, 6)
    expect(view.gain?.pct).toBeCloseTo(20, 6)
  })

  it('claims no gain while a split is unanswered, since the price is per new share', () => {
    const cost = { amount: 1000, currency: 'USD' } as const
    const view = gainView(
      [
        { id: 24, symbol: 'DDD', currency: 'USD', price: 12, cost },
        { id: 25, symbol: 'EEE', currency: 'USD', price: 120, cost, answered: true },
      ],
      new Map(['DDD', 'EEE'].map((symbol) => [symbol, { at: SPLIT_AT, ratio: 10 }])),
    )

    expect(rowNamed(view, 'DDD')?.gain).toBeNull()
    expect(rowNamed(view, 'EEE')?.gain).toEqual({ amount: 200, currency: 'USD', pct: 20 })
    expect(view.gain).toMatchObject({ covered: 1, of: 2 })
    expect(view.gain?.amount).toBeCloseTo(180, 6)
  })

  it('compares in the base currency when the cost was paid in it', () => {
    const view = gainView([
      {
        id: 22,
        symbol: 'BBB',
        currency: 'USD',
        price: 100,
        cost: { amount: 1000, currency: 'EUR' },
      },
    ])

    expect(rowNamed(view, 'BBB')?.gain).toEqual({ amount: -100, currency: 'EUR', pct: -10 })
  })

  it('claims no gain when the cost currency would need a rate it does not have', () => {
    const view = gainView([
      {
        id: 23,
        symbol: 'CCC',
        currency: 'USD',
        price: 100,
        cost: { amount: 4000, currency: 'RON' },
      },
      { id: 24, symbol: 'DDD', currency: 'EUR', price: 50, cost: null },
    ])

    expect(rowNamed(view, 'CCC')?.gain).toBeNull()
    expect(rowNamed(view, 'CCC')?.cost).toEqual({ amount: 4000, currency: 'RON' })
    expect(view.gain).toBeNull()
  })

  it('states how many holdings the total covers', () => {
    const view = gainView([
      {
        id: 25,
        symbol: 'EEE',
        currency: 'EUR',
        price: 110,
        cost: { amount: 1000, currency: 'EUR' },
      },
      { id: 26, symbol: 'FFF', currency: 'EUR', price: 50, cost: null },
    ])

    expect(view.gain).toMatchObject({ amount: 100, covered: 1, of: 2 })
  })

  it('never states a gain on a debt', () => {
    const view = shapeHoldings(
      {
        ...portfolioOf(LEDGER),
        holdings: LEDGER.map((seed) => ({
          ...holdingOf(seed),
          costBasis: { amount: 1000, currency: 'EUR' },
        })),
      },
      'account',
    )
    const debt = view.groups.flatMap((group) => group.rows).find((row) => row.owed)

    expect(debt?.gain).toBeNull()
    expect(view.gain?.of).toBe(3)
  })

  it('computes a -100% gain for a legitimately zero-valued foreign-currency manual holding', () => {
    const worthless: HoldingDoc = {
      ...holdingOf({ id: 50, kind: 'stock', accountId: BROKER.id, amount: 0 }),
      name: 'Wiped out',
      manualValue: { amount: 0, currency: 'USD' },
      costBasis: { amount: 1000, currency: 'USD' },
    }
    const portfolio: Portfolio = {
      holdings: [worthless],
      accounts: [BANK, BROKER],
      snapshots: [],
      timeZone: 'UTC',
      splits: new Map(),
      dividends: new Map(),
      targets: null,
      previousClose: null,
      fxRates: [],
      breakdown: computeNetWorth({
        baseCurrency: 'EUR',
        holdings: [
          {
            ...toNetWorth({ id: 50, kind: 'stock', accountId: BROKER.id, amount: 0 }),
            name: 'Wiped out',
            manualValue: { amount: 0, currency: 'USD', asOf: NOW.toISOString() },
          },
        ],
        prices: [],
        fxRates: [{ base: 'USD', quote: 'EUR', rate: 0.9, fetchedAt: AT, checkedAt: AT }],
        thresholds: {
          priceStaleAfterMinutes: 120,
          fxStaleAfterHours: 36,
          manualValueStaleAfterDays: 180,
        },
        asOf: NOW,
      }),
    }

    const view = shapeHoldings(portfolio, 'account')
    const row = view.groups[0]?.rows[0]

    expect(row?.gain).toEqual({ amount: -1000, currency: 'USD', pct: -100 })
    expect(view.gain?.amount).toBeCloseTo(-900, 6)
    expect(view.gain?.pct).toBeCloseTo(-100, 6)
  })
})

describe('a holding leads to the research note on its symbol', () => {
  const portfolio = portfolioOf(LEDGER)
  const withSymbol: Portfolio = {
    ...portfolio,
    holdings: portfolio.holdings.map((holding) =>
      holding.id === 1 ? { ...holding, symbol: 'ASML.AS' } : holding,
    ),
  }

  it('links the matching holding only, and says where it is held for the search', () => {
    const rows = shapeHoldings(withSymbol, 'account', new Map([['ASML.AS', 9]])).groups.flatMap(
      (group) => group.rows,
    )
    expect(rows.filter((row) => row.noteId !== null).map((row) => [row.id, row.noteId])).toEqual([
      [1, 9],
    ])
    expect(rows.find((row) => row.id === 1)?.about).toContain('Broker')
  })
})
