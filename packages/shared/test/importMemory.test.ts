import { describe, expect, it } from 'vitest'
import {
  codesIn,
  guessColumns,
  headersKey,
  type ImportLayout,
  isinIn,
  layoutFor,
  learnImport,
  NO_IMPORT_MEMORY,
  readImportMemory,
  readImportTable,
} from '../src'

const HEADERS = headersKey(['Product', 'ISIN', 'Aantal']) ?? ''

const LAYOUT: ImportLayout = {
  list: 'trades',
  headers: HEADERS,
  columns: { name: 0, isin: 1, quantity: 2 },
  dayOrder: 'day-first',
}

describe('isinIn', () => {
  it('takes an ISIN with a check digit that fits, in any spacing it is printed in', () => {
    expect(isinIn('US0378331005')).toBe('US0378331005')
    expect(isinIn(' us03 7833 1005 ')).toBe('US0378331005')
    expect(isinIn('US0378331006')).toBeNull()
    expect(isinIn('AAPL')).toBeNull()
  })
})

describe('the ISIN of a row', () => {
  it('comes from its own column, or from a column of symbols that holds one', () => {
    const { headers } = readImportTable('Product,ISIN,Quantity\nApple,US0378331005,3')
    expect(guessColumns(headers)).toEqual({ name: 0, isin: 1, quantity: 2 })
    expect(codesIn(['AAPL', 'US0378331005'], { symbol: 0, isin: 1 })).toEqual({
      symbol: 'AAPL',
      isin: 'US0378331005',
    })
    expect(codesIn(['US0378331005'], { symbol: 0 })).toEqual({ symbol: '', isin: 'US0378331005' })
  })
})

describe('the memory of imports', () => {
  it('tells lists apart by their headings, and not by places without names', () => {
    expect(HEADERS).not.toBe('')
    expect(headersKey(['Column 1', 'Column 2'])).toBeNull()
    expect(headersKey(['x'.repeat(5000)])).toBeNull()
  })

  it('keeps a reading the app would not guess, and forgets it once the guess is right', () => {
    const kept = learnImport(NO_IMPORT_MEMORY, { layout: LAYOUT, guessed: false, symbols: {} })
    expect(layoutFor(kept ?? NO_IMPORT_MEMORY, 'trades', HEADERS)).toEqual(LAYOUT)
    expect(layoutFor(kept ?? NO_IMPORT_MEMORY, 'holdings', HEADERS)).toBeNull()
    expect(readImportMemory(JSON.parse(JSON.stringify(kept)))).toEqual(kept)

    const again = { layout: LAYOUT, guessed: false, symbols: {} }
    expect(learnImport(kept ?? NO_IMPORT_MEMORY, again)).toBeNull()
    expect(learnImport(kept ?? NO_IMPORT_MEMORY, { ...again, guessed: true })?.layouts).toEqual([])
  })

  it('keeps the latest symbol of an ISIN and drops what it cannot use', () => {
    const memory = { layouts: [], symbols: { US0378331005: 'AAPL' } }
    const learnt = { layout: null, guessed: true, symbols: { US0378331005: 'APC.DE' } }
    expect(learnImport(memory, learnt)?.symbols).toEqual({ US0378331005: 'APC.DE' })
    expect(
      readImportMemory({
        layouts: [{ list: 'other' }, { ...LAYOUT, columns: { name: -1, secret: 2, isin: 1 } }],
        symbols: { US0378331005: 'AAPL', nonsense: 'X', US0378331006: 'AAPL' },
      }),
    ).toEqual({
      layouts: [{ ...LAYOUT, columns: { isin: 1 } }],
      symbols: { US0378331005: 'AAPL' },
    })
  })
})
