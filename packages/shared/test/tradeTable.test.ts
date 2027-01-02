import { describe, expect, it } from 'vitest'
import {
  feesNotAdded,
  guessDayOrder,
  guessSigns,
  guessTradeColumns,
  guessTradeMark,
  readTradeTable,
  type TradeReading,
  tradeRowFrom,
} from '../src'

const rowsOf = (lines: readonly string[], over: Partial<TradeReading> = {}) => {
  const table = readTradeTable(lines.join('\n'))
  const columns = guessTradeColumns(table)
  const decimalMark = guessTradeMark(table, columns)
  const reading: TradeReading = {
    columns,
    decimalMark,
    signs: guessSigns(table, columns, decimalMark),
    dayOrder: guessDayOrder(table, columns),
    currency: 'EUR',
    ...over,
  }
  return table.rows.map((row) => tradeRowFrom(row, table.headers, reading))
}

const reads = (lines: readonly string[], over: Partial<TradeReading> = {}) =>
  rowsOf(lines, over).map(({ read }) => read)

describe('a history of trades', () => {
  it('reads one with an action, a total and a currency for each amount', () => {
    expect(
      rowsOf([
        'Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total,Currency (Total)',
        'Market buy,2025-01-03 14:22:11,US67066G1040,NVDA,Nvidia,10,138.50,USD,1.03,1344.66,EUR',
        'Dividend (Ordinary),2025-04-02 09:00:00,US67066G1040,NVDA,Nvidia,10,0.01,USD,,0.08,EUR',
        'Deposit,2025-01-02 10:00:00,,,,,,,,2000.00,EUR',
      ]),
    ).toMatchObject([
      {
        name: 'Nvidia',
        symbol: 'NVDA',
        read: { type: 'buy', day: '2025-01-03', quantity: 10, amount: 1344.66, currency: 'EUR' },
      },
      {
        name: 'Nvidia',
        symbol: 'NVDA',
        read: {
          type: 'dividend',
          day: '2025-04-02',
          quantity: null,
          amount: 0.08,
          currency: 'EUR',
        },
      },
      { name: '', symbol: '', read: 'type' },
    ])
  })

  it('reads the cash operations of XTB, which has the units only in its comments', () => {
    const rows = rowsOf([
      'CASH OPERATION HISTORY;;;;;',
      'ID;Type;Time;Comment;Symbol;Amount',
      '901;Deposit;02.01.2026 09:00:00;Deposit;;1000,00',
      '902;Stock purchase;05.01.2026 10:10:00;OPEN BUY 4/4.0442 @ 74.190;ABC.US;-296,76',
      '903;Stocks/ETF sale;20.02.2026 15:30:00;CLOSE BUY 1.125/4 @ 80.00;VOD.UK;120,00',
      '904;DIVIDENT;02.03.2026 12:00:00;ABC.US USD 0.2500/ SHR;ABC.US;0,85',
      '905;Withholding Tax;02.03.2026 12:00:00;ABC.US USD WHT 15%;ABC.US;-0,13',
      '906;Stock purchase;03.03.2026 12:00:00;OPEN SELL 2 @ 10.00;ABC.US;-20,00',
      '907;Free-funds Interest;31.03.2026 23:00:00;Free-funds Interest 2026-03;;0,42',
    ])
    expect(rows.map(({ symbol, read }) => [symbol, read])).toEqual([
      ['', 'type'],
      ['ABC', { type: 'buy', day: '2026-01-05', quantity: 4, amount: 296.76, currency: 'EUR' }],
      ['VOD.L', { type: 'sell', day: '2026-02-20', quantity: 1.125, amount: 120, currency: 'EUR' }],
      [
        'ABC',
        { type: 'dividend', day: '2026-03-02', quantity: null, amount: 0.85, currency: 'EUR' },
      ],
      ['ABC', { type: 'fee', day: '2026-03-02', quantity: null, amount: 0.13, currency: 'EUR' }],
      ['ABC', 'quantity'],
      ['', { type: 'interest', day: '2026-03-31', quantity: null, amount: 0.42, currency: 'EUR' }],
    ])
  })

  it('names a share of XTB after the instrument, not after the product', () => {
    expect(
      rowsOf([
        'Type;Ticker;Instrument;Time;Amount;ID;Comment;Product',
        'Stock purchase;VWCE.DE;World fund;2026-01-05 10:00:00;-10;1;OPEN BUY 0.1 @ 100.00;My Trades',
      ]),
    ).toMatchObject([{ name: 'World fund', symbol: 'VWCE.DE', read: { quantity: 0.1 } }])
  })

  it('leaves the symbols of a list with a column of units alone', () => {
    expect(
      rowsOf([
        'Date,Type,Symbol,Quantity,Amount,Comment',
        '2026-01-05,Buy,VOD.UK,3,10,OPEN BUY 4 @ 1',
      ]),
    ).toMatchObject([{ symbol: 'VOD.UK', read: { quantity: 3 } }])
  })

  it('reads one without an action, with currencies in columns that have no heading', () => {
    expect(
      reads([
        'Date,Time,Product,ISIN,Quantity,Price,,Local value,,Value,,Transaction fees,,Total,',
        '14-02-2025,09:04,VWCE,IE00BK5BQT80,5,"128,50",EUR,"-642,50",EUR,"-642,50",EUR,"-1,00",EUR,"-643,50",EUR',
        '03-03-2025,09:04,VWCE,IE00BK5BQT80,-2,"130,00",EUR,"260,00",EUR,"260,00",EUR,"-1,00",EUR,"259,00",EUR',
      ]),
    ).toEqual([
      { type: 'buy', day: '2025-02-14', quantity: 5, amount: 643.5, currency: 'EUR' },
      { type: 'sell', day: '2025-03-03', quantity: 2, amount: 259, currency: 'EUR' },
    ])
  })

  it('adds the fees to a purchase and takes them off a sale when the amount leaves them out', () => {
    expect(
      reads([
        'TradeDate;Symbol;Buy/Sell;Quantity;TradePrice;Proceeds;IBCommission;CurrencyPrimary',
        '20250103;AAPL;BUY;10;200;-2000;-1.5;USD',
        '20250203;AAPL;SELL;-10;210;2100;-1.5;USD',
      ]),
    ).toEqual([
      { type: 'buy', day: '2025-01-03', quantity: 10, amount: 2001.5, currency: 'USD' },
      { type: 'sell', day: '2025-02-03', quantity: 10, amount: 2098.5, currency: 'USD' },
    ])
  })

  it('reads a Romanian one, with the price for each unit and a commission', () => {
    expect(
      reads([
        'Data tranzacției;Simbol;Tip;Cantitate;Preț;Comision;Monedă',
        '03.01.2025;TLV;Cumpărare;100;27,50;5,00;RON',
        '4 mai 2025;TLV;Vânzare;40;30,00;2,00;RON',
      ]),
    ).toEqual([
      { type: 'buy', day: '2025-01-03', quantity: 100, amount: 2755, currency: 'RON' },
      { type: 'sell', day: '2025-05-04', quantity: 40, amount: 1198, currency: 'RON' },
    ])
  })

  it('does not guess between a day and a month', () => {
    const lines = ['Date,Type,Symbol,Quantity,Amount', '03/04/2025,Buy,VWCE,1,100']
    expect(reads(lines)).toEqual(['date'])
    expect(reads(lines, { dayOrder: 'month-first' })).toMatchObject([{ day: '2025-03-04' }])
    expect(reads(lines, { dayOrder: 'day-first' })).toMatchObject([{ day: '2025-04-03' }])
    expect(reads([...lines, '04/25/2025,Buy,VWCE,1,100'])).toMatchObject([
      { day: '2025-03-04' },
      { day: '2025-04-25' },
    ])
  })

  it('reads dates with dots day first, unless the list or the member says otherwise', () => {
    const lines = ['Date;Type;Symbol;Quantity;Amount', '03.04.2025;Buy;VWCE;1;100']
    expect(reads(lines)).toMatchObject([{ day: '2025-04-03' }])
    expect(reads(lines, { dayOrder: 'month-first' })).toMatchObject([{ day: '2025-03-04' }])
    expect(reads([...lines, '12.31.2025;Buy;VWCE;1;100'])).toMatchObject([
      { day: '2025-03-04' },
      { day: '2025-12-31' },
    ])
  })

  it.each([
    ['2025-01-03T10:00:00Z', '2025-01-03'],
    ['20250103;093000', '2025-01-03'],
    ['Jan 3, 2025', '2025-01-03'],
    ['3 ian. 2025', '2025-01-03'],
    ['03-Jan-25', '2025-01-03'],
    ['31.01.25', '2025-01-31'],
  ])('reads the day in %s', (written, day) => {
    expect(
      reads(['Date\tType\tSymbol\tQuantity\tAmount', `${written}\tBuy\tX\t1\t10`]),
    ).toMatchObject([{ day }])
  })

  it.each([
    ['Dividend tax', 'fee'],
    ['Dividend reinvestment', 'buy'],
    ['Limit sell', 'sell'],
    ['Dobândă', 'interest'],
    ['V', 'sell'],
    ['Răscumpărare', 'sell'],
    ['Dividend (Tax exempted)', 'dividend'],
    ['Dividend (net of tax)', 'dividend'],
    ['Non-taxable dividend', 'dividend'],
    ['DIVIDENT', 'dividend'],
    ['Tax-free dividend', 'dividend'],
    ['YOU SOLD SCHWAB US DIVIDEND EQUITY ETF', 'sell'],
    ['YOU BOUGHT PINTEREST INC', 'buy'],
    ['Cumpărare (comision inclus)', 'buy'],
    ['Buy commission', 'fee'],
  ])('takes %s as a %s', (word, type) => {
    expect(reads(['Date,Type,Symbol,Quantity,Amount', `2025-01-03,${word},X,1,10`])).toMatchObject([
      { type },
    ])
  })

  it('says what it could not read', () => {
    expect(
      reads([
        'Date,Type,Symbol,Quantity,Amount,Currency',
        '2025-01-03,Stock split,X,10,0,EUR',
        '2025-02-31,Buy,X,10,100,EUR',
        '2025-01-03,Buy,X,,100,EUR',
        '2025-01-03,Buy,X,10,,EUR',
        '2025-01-03,Dividend,X,,-3,EUR',
        '2025-01-03,Buy,X,10,100,XYZ',
      ]),
    ).toEqual(['type', 'date', 'quantity', 'amount', 'amount', 'currency'])
  })

  it.each([
    'Sold inițial',
    'Anulare cumpărare',
    'Sell cancelled',
    'SELL (Ca.)',
    'Storno',
    'Sold precedent',
    'Tax refund',
    'Sell rejected',
    '',
  ])('does not take %s for a trade', (word) => {
    expect(reads(['Date,Type,Symbol,Quantity,Amount', `2025-01-03,${word},X,1,10`])).toEqual([
      'type',
    ])
  })

  it('refuses a lot that a sale closed', () => {
    expect(
      reads([
        'DataDiscriminator,Symbol,Date/Time,Quantity,T. Price,Proceeds,Comm/Fee',
        'Order,AAPL,"2025-02-03, 10:00:00",-10,210,2100,-1.5',
        'ClosedLot,AAPL,2025-01-03,10,200,,',
      ]),
    ).toMatchObject([{ type: 'sell', amount: 2098.5 }, 'type'])
  })

  it('does not take a quantity that can be read two ways', () => {
    expect(reads(['Date;Type;Symbol;Quantity;Amount', '2025-01-03;Buy;X;1.500;900'])).toEqual([
      'quantity',
    ])
  })

  it('takes fees for fees, and finds out whether an amount includes them', () => {
    const head = 'Date,Type,Symbol,Quantity,Price'
    const row = '2025-01-03,Buy,X,10,100'
    const amounts = (...lines: readonly string[]) =>
      reads(lines).map((read) => (typeof read === 'object' ? read.amount : read))
    expect(amounts(`${head},Total fees`, `${row},5`)).toEqual([1005])
    expect(amounts(`${head},Amount,Fee`, `${row},1000,5`)).toEqual([1005])
    expect(amounts(`${head},Amount,Fee`, `${row},1005,5`)).toEqual([1005])
    expect(amounts(`${head},Value,Fee`, `${row},1005,5`)).toEqual([1005])
    expect(amounts(`${head},Total,Fee`, `${row},,5`)).toEqual(['amount'])
    const missing = (...lines: readonly string[]) => {
      const table = readTradeTable(lines.join('\n'))
      return feesNotAdded(table, guessTradeColumns(table))
    }
    expect(missing(`${head},Proceeds,Commission,Taxes`, `${row},1000,5,1`)).toEqual(['Taxes'])
    expect(missing(`${head},Total,Fee`, `${row},1005,5`)).toEqual([])
    expect(missing(`${head},Total,Fee`, `${row},990,5`)).toEqual(['Fee'])
    expect(missing(`${head},Amount,Tax Withheld`, `${row},1000,5`)).toEqual(['Tax Withheld'])
    expect(
      missing(`${head},amount,tax withheld,changed the holding`, `${row},1000,5,false`),
    ).toEqual([])
  })

  it('reads the tax and the note back from our own export, and only from that', () => {
    const head = 'id,date,type,holding id,holding,quantity,amount,currency,tax withheld'
    const [dividend, buy, unread] = reads([
      `${head},changed the holding,notes`,
      "1,2025-02-03,dividend,4,X,,85,USD,15.5,false,'=first",
      '2,2025-02-04,buy,4,X,10,1000,USD,,true,',
      '3,2025-02-05,dividend,4,X,,85,USD,some,false,',
    ])
    expect(dividend).toMatchObject({ amount: 85, taxWithheld: 15.5, notes: '=first' })
    expect(buy).not.toHaveProperty('taxWithheld')
    expect(buy).not.toHaveProperty('notes')
    expect(unread).toBe('amount')
    const [other] = reads([`${head},notes`, '1,2025-02-03,dividend,4,X,,85,USD,15.5,n'])
    expect(other).not.toHaveProperty('taxWithheld')
  })

  it('reads a tax and a note of our own export as they were written', () => {
    const own = (mark: string, row: string) =>
      reads([
        [
          'date',
          'type',
          'holding',
          'amount',
          'currency',
          'tax withheld',
          'changed the holding',
          'notes',
        ].join(mark),
        row,
      ])[0]
    expect(own(',', '2025-02-03,dividend,X,85,USD,15.125,false,')).toMatchObject({
      taxWithheld: 15.125,
    })
    expect(own(';', '2025-02-03;dividend;X;85,5;USD;15,125;false;')).toMatchObject({
      amount: 85.5,
      taxWithheld: 15.125,
    })
    const noted = (end: string) => own(',', `2025-02-03,dividend,X,85,USD,,false,"one${end}two"`)
    expect(noted('\n')).toMatchObject({ notes: 'one\ntwo' })
    expect(noted('\r\n')).toEqual(noted('\n'))
  })

  it('takes a fee off income, and says when there is more fee than income', () => {
    expect(
      reads([
        'Date,Type,Symbol,Quantity,Price,Amount,Fee',
        '2025-01-03,Buy,X,10,100,1000,5',
        '2025-02-03,Dividend,X,,,100,5',
        '2025-03-03,Interest,X,,,2,5',
      ]).map((read) => (typeof read === 'object' ? read.amount : read)),
    ).toEqual([1005, 95, 'amount'])
  })

  it.each([
    ['2025-01-03T10:00:07Z', '10:00:07'],
    ['2025-01-03 9:04', '09:04:00'],
    ['1/13/2025 2:03 PM', '14:03:00'],
    ['1/13/2025 12:03:09 am', '00:03:09'],
    ['20250103;093000', '09:30:00'],
    ['2025-01-03 09:30:00 PST', '09:30:00'],
    ['2025-01-03 14:03 AEST', '14:03:00'],
    ['2025-01-03 14:03:10 America/New_York', '14:03:10'],
    ['2025-01-03 2:03 p.m.', '14:03:00'],
    ['2025-01-03', null],
    ['20250103', null],
  ])('reads the time in %s', (written, time) => {
    const table = readTradeTable(`Date\tType\tSymbol\tQuantity\tAmount\n${written}\tBuy\tX\t1\t10`)
    const columns = guessTradeColumns(table)
    expect(
      tradeRowFrom(table.rows[0] ?? [], table.headers, {
        columns,
        decimalMark: '.',
        dayOrder: 'month-first',
        currency: 'EUR',
        signs: guessSigns(table, columns, '.'),
      }).time,
    ).toBe(time)
  })

  it('tells what came back from what was charged when the list writes signs', () => {
    expect(
      reads([
        'Date,Type,Symbol,Quantity,Proceeds,Comm/Fee',
        '2025-01-03,Buy,X,10,-1000,-1',
        '2025-01-03,Buy,X,10,-1000,-1',
        '2025-01-04,Sell,X,5,600,0.35',
        '2025-01-05,Withholding tax,X,,-3,',
        '2025-01-06,Withholding tax,X,,3,',
      ]).map((read) => (typeof read === 'object' ? read.amount : read)),
    ).toEqual([1001, 1001, 600.35, 3, 'amount'])
  })

  it('takes the day of the trade, not the one it settled, and trusts no mixed dates', () => {
    expect(
      reads([
        'Data decontării;Data tranzacționării;Tip;Simbol;Cantitate;Suma',
        '07.01.2025;03.01.2025;Cumpărare;X;1;10',
      ]),
    ).toMatchObject([{ day: '2025-01-03' }])
    const mixed = ['13/02/2025', '02/14/2025', '03/04/2025'].map((day) => `${day},Buy,X,1,10`)
    expect(reads(['Date,Type,Symbol,Quantity,Amount', ...mixed])).toEqual(['date', 'date', 'date'])
  })

  it('needs a sale among them to take units without a word for purchases', () => {
    expect(reads(['Date,Symbol,Quantity,Amount', '2025-01-03,X,1,10'])).toEqual(['type'])
    expect(
      reads(['Date,Buy / Sell,Symbol,Quantity,Amount', '2025-01-03,Sell,X,1,10']),
    ).toMatchObject([{ type: 'sell' }])
    expect(reads(['Date,Type,Symbol,Quantity,Amount', '2025-01-03,Buy,X,-1,10'])).toEqual([
      'quantity',
    ])
  })

  it('leaves out an order that was not carried out', () => {
    expect(
      reads([
        'Date,Type,Status,Symbol,Quantity,Amount',
        '2025-01-03,Buy,Filled,X,1,10',
        '2025-01-03,Buy,Cancelled,X,1,10',
      ]),
    ).toMatchObject([{ type: 'buy' }, 'type'])
  })

  it('tells a rebate by the sign that most fees have', () => {
    const head = 'Date,Type,Symbol,Quantity,Proceeds,Fee'
    const withFees = (...fees: readonly number[]) =>
      reads([head, ...fees.map((fee) => `2025-01-03,Buy,X,10,1000,${fee}`)]).map((read) =>
        typeof read === 'object' ? read.amount : read,
      )
    expect(withFees(5, 5, -1)).toEqual([1005, 1005, 999])
    expect(withFees(-5, -5, 1)).toEqual([1005, 1005, 999])
    expect(withFees(5, -1)).toEqual(['amount', 'amount'])
  })

  it('does not take the price of a unit for a dividend, or a dash for a name', () => {
    expect(
      rowsOf(['Date,Type,Symbol,Name,Quantity,Price', '2025-01-03,Dividend,-,Bond A,100,0.25']),
    ).toMatchObject([{ symbol: '', name: 'Bond A', read: 'amount' }])
  })

  it.each(['Trade currency', 'Currency code', 'Settlement currency'])('reads the %s', (heading) => {
    expect(
      reads([`Date,Type,Symbol,Quantity,Amount,${heading}`, '2025-01-03,Buy,X,1,10,USD']),
    ).toMatchObject([{ currency: 'USD' }])
  })
})
