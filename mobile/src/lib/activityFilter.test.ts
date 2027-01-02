import { describe, expect, test } from 'bun:test'
import type { LedgerTransaction, TransactionType } from '@portfolio/shared'
import { choicesOf, isFiltered, NO_FILTER, narrowed } from './activityFilter'

const entry = (
  id: number,
  holdingId: number,
  type: TransactionType,
  day: string,
): LedgerTransaction => ({
  id,
  holdingId,
  type,
  day,
  quantity: null,
  amount: 1,
  currency: 'EUR',
  notes: null,
  taxWithheld: null,
  changesHolding: false,
  recordedAt: null,
  updatedAt: null,
})

const DATA = {
  entries: [
    entry(1, 1, 'dividend', '2026-05-01'),
    entry(2, 2, 'buy', '2026-01-02'),
    entry(3, 1, 'buy', '2024-12-31'),
    // Its holding is no longer known.
    entry(4, 9, 'sell', '2024-01-01'),
  ],
  names: [
    [1, 'Banca Transilvania'],
    [2, 'Căi Ferate'],
  ],
  symbols: [[1, 'TLV.RO']],
} as const

const ids = (filter: Partial<typeof NO_FILTER>, data: Parameters<typeof narrowed>[0] = DATA) =>
  narrowed(data, { ...NO_FILTER, ...filter }).map(({ id }) => id)

describe('the filter of the transactions', () => {
  test('keeps everything until something is chosen', () => {
    expect(ids({})).toEqual([1, 2, 3, 4])
    expect(ids({ query: '  ' })).toEqual([1, 2, 3, 4])
    expect(isFiltered({ ...NO_FILTER, query: '  ' })).toBe(false)
    expect(isFiltered({ ...NO_FILTER, year: '2024' })).toBe(true)
  })

  test('finds a holding by its name without accents, or by its symbol', () => {
    expect(ids({ query: 'cai' })).toEqual([2])
    expect(ids({ query: 'tlv' })).toEqual([1, 3])
  })

  test('still finds by name when the server sends no symbols', () => {
    const { entries, names } = DATA
    expect(ids({ query: 'banca' }, { entries, names })).toEqual([1, 3])
  })

  test('joins the words, the kind and the year', () => {
    expect(ids({ type: 'buy' })).toEqual([2, 3])
    expect(ids({ year: '2024' })).toEqual([3, 4])
    expect(ids({ query: 'banca', type: 'buy', year: '2024' })).toEqual([3])
    expect(ids({ query: 'banca', type: 'sell' })).toEqual([])
  })

  test('offers only the kinds and years that exist, the latest year first', () => {
    expect(choicesOf(DATA.entries)).toEqual({
      types: ['buy', 'sell', 'dividend'],
      years: ['2026', '2024'],
    })
  })
})
