import { describe, expect, it } from 'vitest'
import { currencySplit } from './currencySplit'
import { groupTotals, matchesSearch, searchGroups, searchResult } from './holdingSearch'

const row = (name: string, value: number | null, extra: object = {}) => ({
  name,
  symbol: null,
  value,
  owed: false,
  about: 'Broker Revolut Stock',
  ...extra,
})

const group = (title: string, rows: readonly ReturnType<typeof row>[]) => ({
  title,
  meta: ['Bank'],
  ...groupTotals(rows),
  rows,
})

describe('searching holdings', () => {
  it('ignores accents and case, and takes words in any order', () => {
    expect(matchesSearch('timisoara apart', 'Apartament Timișoara')).toBe(true)
    expect(matchesSearch('ȚIRIAC', 'Tiriac fund')).toBe(true)
    expect(matchesSearch('tim cluj', 'Apartament Timișoara')).toBe(false)
  })

  it('totals only what it found and drops empty groups', () => {
    const groups = [
      group('A', [row('Asml', 100), row('Loan', 30, { owed: true }), row('Gold', null)]),
      group('B', [row('Cash', 5, { about: 'Bank' })]),
    ]
    const [only, ...others] = searchGroups(groups, 'revolut', 'account')
    expect(others).toEqual([])
    expect(only).toMatchObject({ subtotal: 70, gross: 100, owed: 30, unvaluedCount: 1 })
    const loan = searchGroups(groups, ' loan ', 'category')
    expect(loan[0]).toMatchObject({ subtotal: -30, meta: ['1 holding'] })
    expect(searchResult(loan, searchGroups(groups, 'gold', 'account'))).toEqual({
      count: 2,
      total: -30,
    })
  })

  it('keeps every group for a blank query', () => {
    const groups = [group('A', [row('Asml', 100)])]
    expect(searchGroups(groups, '  ', 'account')).toBe(groups)
  })

  it('finds a holding by symbol, and works on rows saved before the search terms existed', () => {
    const groups = [group('A', [row('Fund', 1, { symbol: 'VWRA.L', about: undefined })])]
    expect(searchGroups(groups, 'vwra', 'account')).toHaveLength(1)
    expect(searchGroups(groups, 'undefined', 'account')).toHaveLength(0)
  })
})

describe('the currency split', () => {
  it('adds up assets by currency, without debts or unvalued holdings', () => {
    expect(
      currencySplit([
        { kind: 'stock', nativeCurrency: 'USD', value: 10 },
        { kind: 'cash', nativeCurrency: 'EUR', value: 25 },
        { kind: 'etf', nativeCurrency: 'USD', value: 20 },
        { kind: 'liability', nativeCurrency: 'RON', value: 90 },
        { kind: 'gold', nativeCurrency: 'GBP', value: null },
      ]),
    ).toEqual([
      { currency: 'USD', value: 30 },
      { currency: 'EUR', value: 25 },
    ])
  })
})
