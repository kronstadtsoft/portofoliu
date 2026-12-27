import { describe, expect, it } from 'vitest'
import { type HistoryRowState, nothingNewIn } from '../src'

const listOf = (...states: readonly HistoryRowState[]) => ({
  rows: states.map((state, at) => ({ at, label: '', state, trade: null, failure: null })),
})

describe('nothingNewIn', () => {
  it('holds for a list imported before, whatever its other rows still lack', () => {
    expect(nothingNewIn(listOf('recorded', 'recorded'))).toBe(true)
    expect(nothingNewIn(listOf('recorded', 'no-holding', 'type'))).toBe(true)
  })

  it('does not hold while a row can be saved or was misread, or when none was ever saved', () => {
    expect(nothingNewIn(listOf('recorded', 'new'))).toBe(false)
    expect(nothingNewIn(listOf('recorded', 'left-out'))).toBe(false)
    expect(nothingNewIn(listOf('recorded', 'amount'))).toBe(false)
    expect(nothingNewIn(listOf('no-holding', 'type'))).toBe(false)
    expect(nothingNewIn(listOf())).toBe(false)
  })
})
