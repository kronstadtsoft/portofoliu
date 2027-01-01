import {
  kindName,
  learnImport,
  NO_IMPORT_MEMORY,
  readKindName,
  symbolName,
} from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { readLanguageFrom } from '../app/i18n/language'
import { RO } from '../app/i18n/ro'
import { ANSWERS } from '../app/i18n/ro/answers'
import { learn } from '../app/i18n/text'
import { columnSelects, nameKey, type ReadList, readList } from '../app/lib/holdings-import'

/** The form as the page drawn from a list posts it, with what the member changed on it. */
const posted = (list: ReadList, changes: Record<string, string> = {}): FormData => {
  const form = new FormData()
  const fields: Record<string, string> = {
    symbolColumn: String(list.draft.columns.symbol ?? ''),
    kindColumn: String(list.draft.columns.kind ?? ''),
    decimalMark: list.draft.decimalMark ?? '',
    guessedMark: list.guessedMark ?? '',
    currency: list.draft.currency,
    ...Object.fromEntries(columnSelects(list.draft).map(({ name, value }) => [name, value])),
    ...Object.fromEntries(
      list.rows.flatMap(({ at, symbol, kind, readKind }) => [
        [symbolName(at), symbol],
        [kindName(at), kind ?? ''],
        [readKindName(at), readKind ?? ''],
      ]),
    ),
    ...changes,
  }
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value)
  }
  for (const { at, included } of list.rows) {
    if (included) {
      form.append('include', String(at))
    }
  }
  return form
}

const first = (text: string): ReadList => readList(new FormData(), text, 'EUR')

const kinds = (list: ReadList) => list.sent.map((row) => row['kind'])

describe('the kind of an imported row', () => {
  it('stays as the member picked it, however often the list is checked', () => {
    const text = 'Name;Symbol;Type;Quantity\nWorld fund;VWCE.DE;Stock;3'
    const picked = readList(posted(first(text), { [kindName(0)]: 'etf' }), text, 'EUR')
    expect(kinds(picked)).toEqual(['etf'])
    expect(kinds(readList(posted(picked), text, 'EUR'))).toEqual(['etf'])

    const taken = readList(posted(picked, { [kindName(0)]: '' }), text, 'EUR')
    expect(kinds(taken)).toEqual([null])
  })

  it('is read again when a symbol makes the account type beside it mean nothing', () => {
    const text = 'Name;Code;Type;Quantity\nWorld fund;VWCE.DE;Cash;3'
    const unmapped = first(text)
    expect(kinds(unmapped)).toEqual(['cash'])

    expect(kinds(readList(posted(unmapped, { [symbolName(0)]: 'VWCE.DE' }), text, 'EUR'))).toEqual([
      null,
    ])
    expect(kinds(readList(posted(unmapped, { 'column.symbol': '1' }), text, 'EUR'))).toEqual([null])
  })

  it('comes back when a wrong symbol is cleared', () => {
    const text = 'Name;Symbol;Type;Value\nCash EUR;EUR;Cash;1000,50'
    const wrong = first(text)
    expect(kinds(wrong)).toEqual([null])
    expect(kinds(readList(posted(wrong, { [symbolName(0)]: '' }), text, 'EUR'))).toEqual(['cash'])
  })

  it('stays as picked on a page in Romanian too', () => {
    readLanguageFrom(() => 'ro')
    learn(RO, ANSWERS)
    const text = 'Name;Symbol;Type;Quantity\nWorld fund;VWCE.DE;Stock;3'
    const picked = readList(posted(first(text), { [kindName(0)]: 'etf' }), text, 'EUR')
    readLanguageFrom(() => 'en')
    expect(kinds(picked)).toEqual(['etf'])
  })
})

describe('a list of holdings with ISINs', () => {
  const text = 'Product,ISIN,Quantity\nSome fund,IE00BK5BQT80,2\nApple,US0378331005,3'

  it('takes the symbol from an open holding of the same name, and from the last import', () => {
    const byName = new Map([[nameKey('SOME FUND'), 'VWCE.DE']])
    const list = readList(new FormData(), text, 'EUR', { memory: NO_IMPORT_MEMORY, byName })
    expect(list.rows.map(({ symbol }) => symbol)).toEqual(['VWCE.DE', ''])

    const typed = readList(posted(list, { [symbolName(1)]: 'aapl' }), text, 'EUR')
    expect(typed.learnt).toMatchObject({
      guessed: true,
      symbols: { IE00BK5BQT80: 'VWCE.DE', US0378331005: 'AAPL' },
    })

    const memory = learnImport(NO_IMPORT_MEMORY, typed.learnt) ?? NO_IMPORT_MEMORY
    const again = readList(new FormData(), text, 'EUR', { memory, byName: new Map() })
    expect(again.rows.map(({ symbol }) => symbol)).toEqual(['VWCE.DE', 'AAPL'])
    expect(again.remembered).toBe(false)
  })

  it('leaves a symbol that the member took out of the page as it is', () => {
    const memory = { layouts: [], symbols: { US0378331005: 'AAPL' } }
    const list = readList(new FormData(), text, 'EUR', { memory, byName: new Map() })
    const cleared = posted(list, { [symbolName(1)]: '' })
    expect(readList(cleared, text, 'EUR', { memory, byName: new Map() }).rows[1]?.symbol).toBe('')
  })
})
