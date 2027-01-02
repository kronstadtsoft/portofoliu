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
    rows: table.rows.map((row) =>
      importRowFrom(row, table.headers, { columns, decimalMark, currency: 'EUR' }),
    ),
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

  it('knows a debt by its Romanian and English names', () => {
    const { rows } = read(
      'Denumire;Tip;Valoare\nA;Datorii;1\nB;Împrumut;1\nC;Credit ipotecar;1\nD;Ipotecă;1\n' +
        'E;Datorie;1\nF;Leasing auto;1\nG;Overdraft;1\nH;Obligațiuni;1\n',
    )
    expect(rows.map((row) => row['kind'])).toEqual([
      ...Array.from({ length: 7 }, () => 'liability'),
      'bond',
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
    ['C$1500', { amount: 'C$1500' }],
    ['1500 KZT', { amount: '1500 KZT' }],
    ['1.5M', { amount: '1.5M' }],
    ['1.5E3', { amount: '1.5E3' }],
    ['US$ 12', { amount: 12, currency: 'USD' }],
    ['25,50 lei', { amount: 25.5, currency: 'RON' }],
    ['1234.5 GBX', { amount: 12.345, currency: 'GBP' }],
    ['₺1,500.50', { amount: 1500.5, currency: 'TRY' }],
    ['R$ 80', { amount: 80, currency: 'BRL' }],
    ['19000 ZAc', { amount: 190, currency: 'ZAR' }],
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
    ['Symbol,Quantity,Cost,Currency\nX,1,12,KZT', 'cost'],
    ['Symbol,Quantity,Cost\nX,-1,12', 'quantity'],
    ['Name,Value\nTotal,', 'value'],
  ])('reports %j as a problem instead of guessing', (text, problem) => {
    expect(readImportRow(read(text).rows[0])).toMatchObject({ ok: false, problem })
  })

  it('takes the currency nearest to the figure', () => {
    const { rows } = read(
      'Name,Quantity,Currency,Average price (GBX),Value\nA,10,USD,100,5 CHF\nB,1,USD,,7',
    )
    expect(rows).toMatchObject([
      {
        costBasis: { amount: 10, currency: 'GBP' },
        manualValue: { amount: 5, currency: 'CHF' },
      },
      { manualValue: { amount: 7, currency: 'USD' } },
    ])
  })

  it('reads no figure that is a thousand times more in another reading', () => {
    const { decimalMark, rows } = read('Simbol;Cantitate;Cost\nTLV.RO;1.500;90.000\nX;5;7')
    expect(decimalMark).toBeNull()
    expect(rows).toMatchObject([
      { quantity: '1.500', costBasis: { amount: '90.000' } },
      { quantity: 5, costBasis: { amount: 7 } },
    ])
    expect(readImportRow(rows[0])).toMatchObject({ problem: 'quantity' })
  })

  it('looks at every figure while no column is known', () => {
    expect(read('Titlu;Cod;Buc;Pret\nTLV;TLV.RO;1.500;28,45').decimalMark).toBe(',')
  })

  it.each([
    [
      'Casa\t90,000\nMasina\t5,000',
      [
        ['Casa', '90,000'],
        ['Masina', '5,000'],
      ],
    ],
    [
      'TLV.RO;1,5\nSNP.RO;2,5',
      [
        ['TLV.RO', '1,5'],
        ['SNP.RO', '2,5'],
      ],
    ],
    [
      'Casa;€90000\nMasina;€5000',
      [
        ['Casa', '€90000'],
        ['Masina', '€5000'],
      ],
    ],
  ])('keeps every row and figure of %j whole', (text, rows) => {
    expect(readImportTable(text).rows).toEqual(rows)
  })

  it('keeps an empty first heading in its place', () => {
    expect(read('\tSymbol\tQuantity\nApple\tAAPL\t10').rows).toMatchObject([
      { symbol: 'AAPL', quantity: 10 },
    ])
  })

  it.each([
    [['Symbol', 'Quantity', 'Cost per unit'], { symbol: 0, quantity: 1, unitCost: 2 }],
    [['Symbol', 'Cost per lot'], { symbol: 0 }],
    [['Position', 'Symbol', 'Volume'], { symbol: 1, quantity: 2 }],
    [['Symbol', 'Position'], { symbol: 0, quantity: 1 }],
  ])('reads the headings %j', (headers, columns) => {
    expect(guessColumns(headers)).toEqual(columns)
  })

  it.each([
    ['Equity fund', 'fund'],
    ['Fond de acțiuni', 'fund'],
    ['Exchange Traded Fund', 'etf'],
    ['Acțiuni', 'stock'],
    ['American Depositary Receipt', 'stock'],
    ['BUY', undefined],
  ])('reads the kind %s', (kind, expected) => {
    expect(read(`Symbol,Type,Quantity\nX,${kind},1`).rows[0]?.['kind']).toBe(expected)
  })

  it('finds each column once, also when the heading says more', () => {
    expect(
      guessColumns(['Product', 'Symbol/ISIN', 'Amount', 'Average price (EUR)', 'Value in EUR']),
    ).toEqual({ name: 0, symbol: 1, quantity: 2, unitCost: 3, value: 4 })
  })

  it('takes the currency from the headings only when they agree', () => {
    expect(guessCurrency(['Product', 'Value in EUR', 'Cost EUR'], 'RON')).toBe('EUR')
    expect(guessCurrency(['Cost USD', 'Value in EUR'], 'RON')).toBeNull()
    expect(guessCurrency(['ETF', 'Price'], 'RON')).toBeNull()
  })

  it('takes a bare dollar in the headings for the dollar of the member', () => {
    expect(guessCurrency(['Symbol', 'Cost ($)'], 'EUR')).toBe('USD')
    expect(guessCurrency(['Symbol', 'Cost ($)'], 'CAD')).toBe('CAD')
  })

  it.each([
    ['Cost (p)', '250', { amount: 2.5, currency: 'GBP' }],
    ['Cost (pence)', '250', { amount: 2.5, currency: 'GBP' }],
    ['Cost (lei)', '250', { amount: 250, currency: 'RON' }],
    ['Cost in lei', '250', { amount: 250, currency: 'RON' }],
    ['Cost (usd)', '250', { amount: 250, currency: 'USD' }],
    ['Cost (US$)', '250', { amount: 250, currency: 'USD' }],
    ['Cost (KZT)', '250', { amount: 250, currency: 'KZT' }],
    ['Cost KZT', '250', { amount: 250, currency: 'KZT' }],
    ['Cost (C$)', '250', { amount: 250, currency: 'C$' }],
    ['Cost (total)', '250', { amount: 250, currency: 'EUR' }],
    ['Cost', '--', undefined],
    ['Cost', 'N/A', undefined],
    ['Cost', '12%', { amount: '12%' }],
  ])('reads %s over %s', (heading, cost, costBasis) => {
    expect(read(`Symbol,Quantity,${heading}\nX,1,${cost}`).rows[0]?.['costBasis']).toEqual(
      costBasis,
    )
  })

  it.each([
    ['CAD', 'CAD'],
    ['USD', 'USD'],
    ['EUR', 'USD'],
    ['MXN', 'MXN'],
    ['', 'USD'],
  ])('reads a bare dollar in a row listed in %j', (listed, currency) => {
    const { rows } = read(`Symbol,Quantity,Cost,Currency\nX,1,$12,${listed}`)
    expect(rows[0]).toMatchObject({ costBasis: { amount: 12, currency } })
  })

  it.each([
    [['Position ID', 'Symbol', 'Purchase value'], { symbol: 1, totalCost: 2 }],
    [['Name', 'Value %', 'Value EUR'], { name: 0, value: 2 }],
    [['Symbol', 'Security Type', 'Quantity'], { symbol: 0, kind: 1, quantity: 2 }],
    [['Symbol', 'Qty (Quantity)'], { symbol: 0, quantity: 1 }],
  ])('takes no column that only speaks about a field: %j', (headers, columns) => {
    expect(guessColumns(headers)).toEqual(columns)
  })

  it('does not take shares for cash from the type of their account', () => {
    const { rows } = read('Symbol,Name,Quantity,Value,Type\nAAPL,Apple,1,,Cash\n,Savings,,5,Cash')
    expect(rows.map((row) => row['kind'])).toEqual([undefined, 'cash'])
  })

  it('has nothing to say about an empty text', () => {
    expect(readImportTable(' \n ')).toEqual({ headers: [], rows: [] })
  })
})

describe('a figure written as a formula', () => {
  const columns = { name: 0, quantity: 1, value: 2 }
  const headers = ['Name', 'Quantity', 'Value']

  it('is exact, whatever the mark of the figures beside it', () => {
    const row = ['=7.25', '1.500', '=2.5 lei']
    expect(guessDecimalMark({ headers, rows: [row] }, columns)).toBeNull()
    expect(
      importRowFrom(row, headers, { columns, decimalMark: ',', currency: 'EUR' }),
    ).toMatchObject({ name: '7.25', quantity: 1500, manualValue: { amount: 2.5, currency: 'RON' } })
  })

  it.each(['=1,500', '=1.500,25', '=1 500,5', '=A1'])('is not read from %s', (text) => {
    const row = ['Gold', text, '1']
    expect(
      importRowFrom(row, headers, { columns, decimalMark: ',', currency: 'EUR' }),
    ).toMatchObject({ quantity: text })
  })
})
