import { holdingsNamed } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { activityFilterOf, activityWhere, isFiltered, NO_FILTER } from '../app/lib/activity-filter'

const HOLDINGS = [
  { id: 1, name: 'Fond Timișoara', symbol: null },
  { id: 2, name: 'World Index', symbol: 'VWCE.DE' },
  { id: 3, name: 'World Bonds', symbol: 'AGGH.DE' },
]

const where = (search: string) => activityWhere(activityFilterOf(new URLSearchParams(search)))

describe('the filters of the transactions', () => {
  it('reads an address without any as no filter', () => {
    const filter = activityFilterOf(new URLSearchParams('all=1&imported=3'))
    expect(filter).toEqual(NO_FILTER)
    expect(isFiltered(filter)).toBe(false)
    expect(where('')).toEqual({})
  })

  it('finds holdings by name or symbol, without accents', () => {
    const found = (query: string) => [...holdingsNamed(query, HOLDINGS)]
    expect(found('timisoara')).toEqual([1])
    expect(found('world')).toEqual([2, 3])
    expect(found('vwce')).toEqual([2])
    expect(found('nothing')).toEqual([])
  })

  it('takes whole days and a type, and drops what is neither', () => {
    expect(where('type=dividend&from=2025-01-01&to=2025-12-31')).toEqual({
      'where[type][equals]': 'dividend',
      'where[date][greater_than_equal]': '2025-01-01T00:00:00.000Z',
      'where[date][less_than_equal]': '2025-12-31T23:59:59.999Z',
    })
    expect(where('type=gift&from=2025-02-31&to=soon')).toEqual({})
  })
})
