import { describe, expect, it } from 'vitest'
import {
  guessColumns,
  guessCurrency,
  guessDecimalMark,
  importRowFrom,
  readImportRow,
  readImportTable,
} from '../src'

const read = (text: string) => {
  const table = readImportTable(text)
  const columns = guessColumns(table.headers)
  const decimalMark = guessDecimalMark(table, columns)
  return {
    table,
    columns,
    decimalMark,
    rows: table.rows.map((row) => importRowFrom(row, { columns, decimalMark, currency: 'EUR' })),
  }
}

describe('reading a list', () => {
  it('reads an English CSV with quotes, a byte order mark and a total per position', () => {
    const { rows } = read(
      '\uFEFFSymbol,Description,Quantity,CostBasisMoney,CurrencyPrimary\r\n' +
        'AAPL,"APPLE, ""INC""",12.5,"1,234.56",USD\r\n\r\n',
    )
    expect(rows).toEqual([
      {
        name: 'APPLE, "INC"',
        symbol: 'AAPL',
        kind: undefined,
        quantity: 12.5,
        costBasis: { amount: 1234.56, currency: 'USD' },
      },
    ])
  })

  it('reads a Romanian list with semicolons, decimal commas and a price per unit', () => {
    const { decimalMark, rows } = read(
      'Portofoliu la 24.12.2026\n' +
        'Simbol;Denumire;Tip;Cantitate;Preț mediu;Monedă\n' +
        'TLV.RO;Banca Transilvania;Acțiuni;1.500;28,45;RON\n' +
        'SNP.RO;OMV Petrom;Acțiuni;10.000;0,7125;RON\n',
    )
    expect(decimalMark).toBe(',')
    expect(rows).toMatchObject([
      { kind: 'stock', quantity: 1500, costBasis: { amount: 42_675, currency: 'RON' } },
      { quantity: 10_000, costBasis: { amount: 7125 } },
    ])
  })

  it('keeps the first row of a list without headings', () => {
    const { table } = read('AAPL\t10\nMSFT\t5')
    expect(table).toEqual({
      headers: ['Column 1', 'Column 2'],
      rows: [
        ['AAPL', '10'],
        ['MSFT', '5'],
      ],
    })
  })

  it('values a row without a symbol by hand, in the currency written beside it', () => {
    const { rows } = read('Name,Symbol,Quantity,Market value\nCash,,,€1500.25\nFlat,,1,90000')
    expect(rows).toMatchObject([
      { quantity: undefined, manualValue: { amount: 1500.25, currency: 'EUR' } },
      { quantity: 1, manualValue: { amount: 90_000, currency: 'EUR' } },
    ])
  })

  it.each([
    ['1234.5 GBX', { amount: 12.345, currency: 'GBP' }],
    ['250p', { amount: 2.5, currency: 'GBP' }],
    ['(1,234.50) USD', { amount: -1234.5, currency: 'USD' }],
    ['1’234.50 CHF', { amount: 1234.5, currency: 'CHF' }],
  ])('reads the cost %s', (cost, costBasis) => {
    const { rows } = read(`Symbol,Quantity,Cost\nX,1,"${cost}"`)
    expect(rows[0]).toMatchObject({ costBasis })
  })

  it.each([
    ['Symbol,Quantity\nX,ten', 'quantity'],
    ['Symbol,Quantity,Cost\nX,1,12..5', 'cost'],
    ['Symbol,Quantity,Cost,Currency\nX,1,12,TRY', 'cost'],
    ['Symbol,Quantity,Cost\nX,-1,12', 'quantity'],
    ['Name,Value\nTotal,', 'value'],
  ])('reports %j as a problem instead of guessing', (text, problem) => {
    expect(readImportRow(read(text).rows[0])).toMatchObject({ ok: false, problem })
  })

  it('finds each column once, also when the heading says more', () => {
    expect(
      guessColumns(['Product', 'Symbol/ISIN', 'Amount', 'Average price (EUR)', 'Value in EUR']),
    ).toEqual({ name: 0, symbol: 1, quantity: 2, unitCost: 3, value: 4 })
  })

  it('takes the currency from the headings only when they agree', () => {
    expect(guessCurrency(['Product', 'Value in EUR', 'Cost EUR'])).toBe('EUR')
    expect(guessCurrency(['Cost USD', 'Value in EUR'])).toBeNull()
    expect(guessCurrency(['ETF', 'Price'])).toBeNull()
  })

  it('has nothing to say about an empty text', () => {
    expect(readImportTable(' \n ')).toEqual({ headers: [], rows: [] })
  })
})
