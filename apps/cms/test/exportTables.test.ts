import { lexicalFromText } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { markdownOf, researchMarkdown, researchPath, slugOf } from '../src/auth/exportResearch'
import {
  csvCell,
  holdingsCsv,
  slimSnapshots,
  snapshotsCsv,
  toCsv,
  transactionsCsv,
} from '../src/auth/exportTables'

const BOM = String.fromCodePoint(0xfe_ff)

const linesOf = (csv: string): string[] => csv.replace(BOM, '').trimEnd().split('\r\n')

describe('csvCell', () => {
  it.each([
    ['=HYPERLINK("x")', `"'=HYPERLINK(""x"")"`],
    ['+1', "'+1"],
    ['-2', "'-2"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\tlead', "'\tlead"],
    ['\rlead', `"'\rlead"`],
    ['Ana, broker', '"Ana, broker"'],
    ['say "hi"', '"say ""hi"""'],
    ['two\nlines', '"two\nlines"'],
    ['plain', 'plain'],
  ])('writes the text %j as %j', (raw, expected) => {
    expect(csvCell(raw)).toBe(expected)
  })

  it('keeps numbers as numbers, so a debt stays negative and summable', () => {
    expect(csvCell(-1500.5)).toBe('-1500.5')
    expect(csvCell(0)).toBe('0')
    expect(csvCell(null)).toBe('')
    expect(csvCell(true)).toBe('true')
  })

  it('starts with a byte-order mark and ends every line with CRLF', () => {
    expect(toCsv(['a', 'b'], [[1, 'x']])).toBe(`${BOM}a,b\r\n1,x\r\n`)
  })
})

describe('holdingsCsv', () => {
  const accounts = [{ id: 1, name: 'Broker' }]
  const snapshots = [
    {
      date: '2026-12-01T00:00:00.000Z',
      baseCurrency: 'RON',
      breakdown: { holdings: [{ holdingId: 5, value: 1 }] },
    },
    {
      date: '2026-12-02T00:00:00.000Z',
      baseCurrency: 'EUR',
      breakdown: {
        holdings: [
          {
            holdingId: 5,
            value: 990.5,
            unitPrice: 9.905,
            nativeCurrency: 'USD',
            nativeValue: 1100,
          },
        ],
      },
    },
  ]

  it('values each holding from the latest daily total and names its account', () => {
    const [header, open, closed] = linesOf(
      holdingsCsv(
        [
          { id: 5, name: 'VWCE', account: 1, kind: 'etf', quantity: 100, symbol: 'VWCE.DE' },
          { id: 6, name: '=evil()', kind: 'liability', closedAt: '2026-11-03T10:00:00.000Z' },
        ],
        accounts,
        snapshots,
      ),
    )
    expect(header).toMatch(/^id,name,account,kind,/)
    expect(open).toContain('5,VWCE,Broker,etf,')
    expect(open).toContain('9.905,USD,1100,990.5,EUR,2026-12-02')
    expect(closed).toContain("6,'=evil(),,liability")
    expect(closed).toContain('2026-11-03')
  })

  it('reads the same from slimmed snapshots, which keep only the latest list of holdings', () => {
    const slim = slimSnapshots(snapshots)
    const holdings = [{ id: 5, name: 'VWCE', account: 1, kind: 'etf', quantity: 100 }]
    expect(slim[0]?.['breakdown']).not.toHaveProperty('holdings')
    expect(holdingsCsv(holdings, accounts, slim)).toBe(holdingsCsv(holdings, accounts, snapshots))
    expect(snapshotsCsv(slim)).toBe(snapshotsCsv(snapshots))
  })

  it('leaves the value empty when there is no daily total yet', () => {
    const [, row] = linesOf(holdingsCsv([{ id: 5, name: 'x' }], [], []))
    expect(row).toBe('5,x,,,,,,,,,,,,,,,,,,,')
  })
})

describe('snapshotsCsv', () => {
  it('lists each day in date order with assets and debts', () => {
    const lines = linesOf(
      snapshotsCsv([
        {
          date: '2026-12-02T00:00:00.000Z',
          baseCurrency: 'EUR',
          totalValue: 900,
          valuedCount: 3,
          unvaluedCount: 0,
          breakdown: { grossAssets: 1000, totalLiabilities: 100 },
        },
        { date: '2026-12-01T00:00:00.000Z', baseCurrency: 'EUR', totalValue: 800 },
      ]),
    )
    expect(lines).toEqual([
      'date,currency,net worth,assets,debts,holdings valued,holdings not valued',
      '2026-12-01,EUR,800,,,,',
      '2026-12-02,EUR,900,1000,100,3,0',
    ])
  })
})

describe('research notes as Markdown', () => {
  const lexical = (...children: unknown[]) => ({ root: { type: 'root', children } })
  const text = (value: string) => ({ type: 'text', text: value })

  it.each([
    ['Ștefan & Fiii S.A.', 'stefan-fiii-s-a'],
    ['  ', 'note'],
    ['../../etc', 'etc'],
    ['x'.repeat(80), 'x'.repeat(60)],
  ])('names %j as %j', (company, slug) => {
    expect(slugOf(company)).toBe(slug)
  })

  it('files each note under its id, so two notes on one company never collide', () => {
    expect(researchPath({ id: 7, company: 'BRD' })).toBe('research/7-brd.md')
  })

  it('renders headings, lists, quotes, links and line breaks', () => {
    expect(
      markdownOf(
        lexical(
          { type: 'heading', tag: 'h2', children: [text('Moat')] },
          { type: 'paragraph', children: [text('one'), { type: 'linebreak' }, text('two')] },
          {
            type: 'list',
            listType: 'number',
            children: [
              { type: 'listitem', children: [text('first')] },
              { type: 'listitem', children: [text('second')] },
            ],
          },
          { type: 'quote', children: [text('said')] },
          {
            type: 'paragraph',
            children: [{ type: 'link', fields: { url: 'https://e.x' }, children: [text('src')] }],
          },
          { type: 'paragraph', children: [] },
        ),
      ),
    ).toBe('### Moat\n\none\ntwo\n\n1. first\n2. second\n\n> said\n\n[src](https://e.x)')
  })

  it('keeps the marks, the numbers and the indents of an edited text', () => {
    const written =
      '**Moat** is *wide*, see [the **report**](https://e.x/a).\n\n3. a\n\n7. b\n  more\n8. c'
    expect(markdownOf(lexicalFromText(written))).toBe(written)
  })

  it('keeps bold beside what only the admin editor can write', () => {
    const code = { ...text('x = 1'), format: 16 }
    const bold = { ...text('Note'), format: 1 }
    expect(markdownOf(lexical({ type: 'paragraph', children: [bold, text(' '), code] }))).toBe(
      '**Note** x = 1',
    )
  })

  it('reads as a note, with only the parts the member filled in', () => {
    const markdown = researchMarkdown(
      {
        id: 3,
        company: 'BRD',
        ticker: 'BRD',
        status: 'watchlist',
        tags: [9],
        thesis: lexical({ type: 'paragraph', children: [text('Cheap bank.')] }),
        intrinsicValue: { valuePerShare: 25, currency: 'RON', method: 'dcf' },
        scenarios: [{ name: 'Bear | worst', valuePerShare: 10, probabilityPct: 30 }],
        updates: [{ date: '2026-12-01T00:00:00.000Z', note: 'Results out.', priceAtUpdate: 19 }],
      },
      new Map([[9, 'Banks']]),
    )
    expect(markdown).toContain('# BRD\n\n- Ticker: BRD')
    expect(markdown).toContain('- Status: Watchlist')
    expect(markdown).toContain('- Tags: Banks')
    expect(markdown).toContain('## Thesis\n\nCheap bank.')
    expect(markdown).toContain('- Intrinsic value per share: 25 RON')
    expect(markdown).toContain('| Bear \\| worst | 10 | 30 |  |')
    expect(markdown).toContain('### 2026-12-01 (price 19)\n\nResults out.')
    expect(markdown).not.toContain('## Bull case')
    expect(markdown).not.toContain('## Checklist')
  })
})

describe('transactionsCsv', () => {
  it('lists entries by day with the name of their holding', () => {
    const [header, first, second] = linesOf(
      transactionsCsv(
        [
          {
            id: 2,
            date: '2026-05-01T00:00:00.000Z',
            type: 'dividend',
            holding: 7,
            amount: 12.5,
            taxWithheld: 2,
          },
          {
            id: 1,
            date: '2026-01-02T00:00:00.000Z',
            type: 'buy',
            holding: { id: 7 },
            quantity: 3,
            amount: 300,
            currency: 'EUR',
            changesHolding: true,
          },
        ],
        [{ id: 7, name: 'World ETF' }],
      ),
    )
    expect(header).toContain('date,type,holding id,holding')
    expect(first).toBe('1,2026-01-02,buy,7,World ETF,3,300,EUR,,true,')
    expect(second).toBe('2,2026-05-01,dividend,7,World ETF,,12.5,,2,false,')
  })
})
