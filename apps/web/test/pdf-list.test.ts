import { describe, expect, it } from 'vitest'
import { fitsHoldings, holdingsNameColumn } from '../app/lib/holdings-import'
import { listInPages, type Piece } from '../app/lib/pdf-list'
import { fitsHistory, historyNameColumn } from '../app/lib/transactions-import'

const HEIGHT = 10
const TOP = 800

/** A text at a place: `left` or `right` is the edge that it lines up with. */
type Placed = readonly [text: string, at: number, side?: 'left' | 'right']

const widthOf = (text: string): number => text.length * 5

/** A page from its lines, each with how far it is below the top. */
const page = (lines: Readonly<Record<number, readonly Placed[]>>): readonly Piece[] =>
  Object.entries(lines).flatMap(([down, cells]) =>
    cells.map(([text, at, side = 'left']) => {
      const left = side === 'left' ? at : at - widthOf(text)
      return {
        text,
        left,
        right: left + widthOf(text),
        bottom: TOP - Number(down),
        height: HEIGHT,
      }
    }),
  )

const holdingsIn = (...pages: readonly (readonly Piece[])[]): readonly string[] => {
  const list = listInPages(pages, fitsHoldings, holdingsNameColumn)
  return list === null ? [] : list.text.split('\n')
}

const HEADINGS: readonly Placed[] = [
  ['Name', 0],
  ['Symbol', 200],
  ['Quantity', 340, 'right'],
  ['Average price', 440, 'right'],
]

const APPLE: readonly Placed[] = [
  ['Apple', 0],
  ['AAPL', 200],
  ['10', 340, 'right'],
  ['150.25', 440, 'right'],
]

describe('a list in a document', () => {
  it('has each figure under its own heading, also where another one is missing', () => {
    expect(
      holdingsIn(
        page({
          0: [['Portfolio statement', 0]],
          40: HEADINGS,
          60: APPLE,
          80: [
            ['Bank with a very long name of its own', 0],
            ['7.5', 440, 'right'],
          ],
          100: [
            ['Page 1 of 2', 400],
            ['Printed today', 0],
          ],
        }),
        page({ 40: HEADINGS, 60: APPLE }),
      ),
    ).toEqual([
      'Name\tSymbol\tQuantity\tAverage price',
      'Apple\tAAPL\t10\t150.25',
      'Bank with a very long name of its own\t\t\t7.5',
      'Apple\tAAPL\t10\t150.25',
    ])
  })

  it('takes headings of two lines, and no title above them', () => {
    expect(
      holdingsIn(
        page({
          0: [['Holdings', 0]],
          12: [
            ['Name', 0],
            ['Symbol', 200],
            ['Quantity', 340, 'right'],
            ['Average', 440, 'right'],
          ],
          22: [['price', 440, 'right']],
          40: APPLE,
        }),
      )[0],
    ).toBe('Name\tSymbol\tQuantity\tAverage price')
  })

  it.each([
    ['above', { 60: APPLE, 72: [['Inc', 0]] as const, 90: APPLE }, ['Apple Inc', 'Apple']],
    ['below', { 60: APPLE, 78: [['The', 0]] as const, 90: APPLE }, ['Apple', 'The Apple']],
    ['far from both', { 60: APPLE, 90: [['Cash', 0]] as const, 120: APPLE }, ['Apple', 'Apple']],
  ])('keeps a name of two lines with the row %s', (_where, rows, names) => {
    const list = holdingsIn(page({ 40: HEADINGS, ...rows }))
    expect(list.slice(1).map((row) => row.split('\t')[0])).toEqual(names)
  })

  it('never makes one figure of two', () => {
    const touching: readonly Placed[] = [
      ['Apple', 0],
      ['AAPL', 200],
      ['10', 330],
      ['150', 342],
    ]
    expect(holdingsIn(page({ 40: HEADINGS, 60: touching }))[1]).toContain('10 / 150')
    const inOneRun: readonly Placed[] = [
      ['Apple', 0],
      ['AAPL', 200],
      ['10          150', 320],
    ]
    expect(holdingsIn(page({ 40: HEADINGS, 60: inOneRun }))[1]).toContain('10 / 150')
  })

  it('is the one that the import needs', () => {
    const trades = page({
      0: HEADINGS,
      20: APPLE,
      60: [
        ['Date', 0],
        ['Type', 100],
        ['Symbol', 200],
        ['Quantity', 340, 'right'],
        ['Total', 440, 'right'],
      ],
      80: [
        ['2025-03-01', 0],
        ['Buy', 100],
        ['AAPL', 200],
        ['2', 340, 'right'],
        ['-300.5', 440, 'right'],
      ],
    })
    expect(holdingsIn(trades)).toEqual([
      'Name\tSymbol\tQuantity\tAverage price',
      'Apple\tAAPL\t10\t150.25',
    ])
    expect(listInPages([trades], fitsHistory, historyNameColumn)).toEqual({
      text: 'Date\tType\tSymbol\tQuantity\tTotal\n2025-03-01\tBuy\tAAPL\t2\t-300.5',
      rows: 1,
      leftOut: [],
    })
  })

  it('puts figures at the right of a column under a heading at its left', () => {
    const headings: readonly Placed[] = [
      ['Name', 0],
      ['Symbol', 100],
      ['Blocked', 200],
      ['Quantity', 300],
      ['Average price', 400],
      ['Currency', 520],
      ['Exchange', 620],
    ]
    const row = (name: string, blocked: string): readonly Placed[] => [
      [name, 0],
      ['AAPL', 100],
      ...(blocked === '' ? [] : [[blocked, 295, 'right'] as const]),
      ['10', 395, 'right'],
      ['150.25', 517, 'right'],
      // Closer to the price than two words are, and still a column of its own.
      ['USD', 520],
    ]
    expect(holdingsIn(page({ 40: headings, 60: row('Apple', '3'), 80: row('Bank', '') }))).toEqual([
      'Name\tSymbol\tBlocked\tQuantity\tAverage price\tCurrency\tExchange',
      'Apple\tAAPL\t3\t10\t150.25\tUSD\t',
      'Bank\tAAPL\t\t10\t150.25\tUSD\t',
    ])
  })

  it('leaves out titles of groups and what every page repeats', () => {
    const footer: readonly Placed[] = [
      ['Printed by the bank', 0],
      ['1', 440, 'right'],
    ]
    const first = page({
      40: HEADINGS,
      55: [['Stocks', 0]],
      70: APPLE,
      200: footer,
    })
    expect(holdingsIn(first, page({ 185: APPLE, 200: footer }))).toEqual([
      'Name\tSymbol\tQuantity\tAverage price',
      'Apple\tAAPL\t10\t150.25',
      'Apple\tAAPL\t10\t150.25',
    ])
  })

  it('names a table of the same kind that it leaves out', () => {
    const other: readonly Placed[] = [
      ...HEADINGS.slice(0, 3),
      ['Average price (EUR)', 480, 'right'],
    ]
    const list = listInPages(
      [page({ 40: HEADINGS, 60: APPLE, 100: other, 120: APPLE })],
      fitsHoldings,
      holdingsNameColumn,
    )
    expect(list).toMatchObject({
      rows: 1,
      leftOut: ['Name, Symbol, Quantity, Average price (EUR)'],
    })
  })

  it('keeps a row that comes again on each page', () => {
    const headings: readonly Placed[] = [
      ['Date', 0],
      ['Type', 100],
      ['Symbol', 200],
      ['Quantity', 340, 'right'],
      ['Total', 440, 'right'],
    ]
    const buy = (day: string): readonly Placed[] => [
      [day, 0],
      ['Buy', 100],
      ['VWCE', 200],
      ['1', 340, 'right'],
      ['110.10', 440, 'right'],
    ]
    const list = listInPages(
      [
        page({ 40: headings, 80: buy('01.01.2026') }),
        page({ 40: headings, 80: buy('02.02.2026') }),
      ],
      fitsHistory,
      historyNameColumn,
    )
    expect(list?.rows).toBe(2)
  })

  it.each([
    [
      'before the figure',
      { 40: HEADINGS, 60: [...APPLE.slice(0, 3), ['USD', 350], ['150.25', 440, 'right']] },
      'USD 150.25',
    ],
    [
      'only in the first row',
      { 40: HEADINGS, 50: [...APPLE.slice(0, 3), ['$', 350], ['99.25', 440, 'right']], 60: APPLE },
      '150.25 $',
    ],
  ] as const)('keeps a currency that stands %s', (_where, lines, cost) => {
    expect(holdingsIn(page(lines)).at(-1)?.split('\t')[3]).toBe(cost)
  })

  it('gives the currency of a title to the rows below it', () => {
    const list = holdingsIn(
      page({
        40: HEADINGS,
        60: [['USD', 0]],
        80: APPLE,
        100: [['Positions in GBP', 0]],
        120: APPLE,
      }),
    )
    expect(list.map((row) => row.split('\t').at(-1))).toEqual(['Currency', 'USD', 'GBP'])
  })

  it('reads two tables side by side one after the other', () => {
    const twice = (cells: readonly Placed[]): readonly Placed[] => [
      ...cells,
      ...cells.map(([text, at, side]): Placed => [text, at + 500, side ?? 'left']),
    ]
    expect(holdingsIn(page({ 40: twice(HEADINGS), 60: twice(APPLE) }))).toHaveLength(3)
  })

  it('keeps a figure whose name stands above and below it', () => {
    expect(
      holdingsIn(
        page({
          40: [
            ['Name', 0],
            ['Value', 440, 'right'],
          ],
          60: [
            ['Cash', 0],
            ['5', 440, 'right'],
          ],
          80: [['World', 0]],
          85: [['1,502.50', 440, 'right']],
          90: [['equity', 0]],
        }),
      ).at(-1),
    ).toBe('World equity\t1,502.50')
  })

  it('is not made up from a letter', () => {
    expect(holdingsIn(page({ 0: [['Dear client,', 0]], 20: [['The value of 10', 0]] }))).toEqual([])
    expect(holdingsIn()).toEqual([])
  })
})
