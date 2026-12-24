import { describe, expect, it } from 'vitest'
import { currencySplit } from './currencySplit'
import { groupTotals, searchHoldings } from './holdingSearch'
import { matchesSearch } from './textSearch'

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

  const sections = (groups: readonly ReturnType<typeof group>[], closed = groups.slice(0, 0)) => ({
    mode: 'account' as const,
    groups,
    archivedGroups: groups.slice(0, 0),
    closedGroups: closed,
  })

  it('totals only what it found and drops empty groups', () => {
    const found = searchHoldings(
      sections([
        group('A', [row('Asml', 100), row('Loan', 30, { owed: true }), row('Gold', null)]),
        group('B', [row('Cash', 5, { about: 'Bank' })]),
      ]),
      'revolut',
    )
    expect(found.groups).toHaveLength(1)
    expect(found.groups[0]).toMatchObject({ subtotal: 70, gross: 100, owed: 30, unvaluedCount: 1 })
    expect(found).toMatchObject({ searching: true, count: 3, total: 70 })
  })

  it('counts closed holdings without adding them, and recounts a category', () => {
    const groups = [group('A', [row('Asml', 100), row('Loan', 30, { owed: true })])]
    const closed = [group('C', [row('Old loan', 8)])]
    const found = searchHoldings({ ...sections(groups, closed), mode: 'category' }, ' loan ')
    expect(found).toMatchObject({ count: 2, total: -30, groups: [{ meta: ['1 holding'] }] })
  })

  it('keeps every group for a blank query', () => {
    const groups = [group('A', [row('Asml', 100)])]
    expect(searchHoldings(sections(groups), '  ')).toMatchObject({ searching: false, groups })
  })

  it('finds a holding by symbol, and works on rows saved before the search terms existed', () => {
    const saved = sections([group('A', [row('Fund', 1, { symbol: 'VWRA.L', about: undefined })])])
    expect(searchHoldings(saved, 'vwra').count).toBe(1)
    expect(searchHoldings(saved, 'undefined').count).toBe(0)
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
