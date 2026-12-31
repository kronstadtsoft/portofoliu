import { describe, expect, it } from 'vitest'
import {
  type ExposedHolding,
  type FundContents,
  isFundContents,
  largestCompanies,
  lookThrough,
  MOST_COMPANIES,
  readFundFile,
} from '../src/index'

const holding = (
  id: number,
  name: string,
  kind: ExposedHolding['kind'],
  symbol: string | null = null,
): ExposedHolding => ({ id, name, kind, symbol, sectors: null, countries: null })

const list = (...rows: readonly (readonly [string, number, string?, string?])[]): FundContents =>
  rows.map(([name, weight, ticker, isin]) => ({
    name,
    weight,
    ...(ticker === undefined ? {} : { ticker }),
    ...(isin === undefined ? {} : { isin }),
  }))

const values = (...all: readonly (readonly [number, number | null])[]) => new Map(all)

/** How many companies some names are, each in a fund of its own. */
const companiesIn = (...lists: readonly FundContents[]): number =>
  lookThrough(
    lists.map((_, at) => holding(at, `Fund ${at}`, 'etf')),
    values(...lists.map((_, at) => [at, 100 - at] as const)),
    new Map(lists.map((lines, at) => [at, lines])),
  ).companies.length

const orders = <T>(all: readonly T[]): readonly (readonly T[])[] =>
  all.length < 2
    ? [all]
    : all.flatMap((one, at) =>
        orders([...all.slice(0, at), ...all.slice(at + 1)]).map((rest) => [one, ...rest]),
      )

describe('the names of companies', () => {
  it.each([
    ['ALPHABET INC CLASS A', 'Alphabet Inc-CL C', 'Alphabet Inc. Class C Capital Stock'],
    ['Novo Nordisk A/S Class B', 'NOVO NORDISK A/S-B', 'Novo Nordisk'],
    ['ATLAS COPCO AB-A SHS', 'ATLAS COPCO CLASS A'],
    ['The Coca-Cola Co.', 'COCA COLA COMPANY', 'Coca-Cola Co/The'],
    ['Home Depot Inc/The', 'HOME DEPOT INC'],
    ['Eli Lilly and Company', 'ELI LILLY & CO', 'Eli Lilly'],
    ['Amazon.com Inc.', 'AMAZON COM INC'],
    ['ROCHE HOLDING PAR AG', 'Roche Holding AG'],
    ['SIEMENS N AG', 'Siemens AG'],
    ['Ørsted A/S', 'ORSTED A/S'],
    ['CHINA CONSTRUCTION BANK CORP H', 'China Construction Bank Corporation Class H'],
  ])('are one for %s', (...names) => {
    expect(companiesIn(...names.map((name) => list([name, 2])))).toBe(1)
  })

  it.each([
    ['MERCK & CO INC', 'MERCK KGAA'],
    ['Merck & Co., Inc.', 'MERCK'],
    ['Banco Santander SA', 'Sanofi SA'],
    ['AB', 'A'],
    ['Vitamin C', 'Vitamin'],
    ['腾讯控股', '阿里巴巴'],
  ])('are two for %s and %s', (one, other) => {
    expect(companiesIn(list([one, 2, 'SAN']), list([other, 1, 'SAN']))).toBe(2)
  })

  it('are two when their codes are of two countries, unless one is a receipt', () => {
    const parent = list(['Siemens AG', 2, 'SIE', 'DE0007236101'])
    expect(companiesIn(parent, list(['Siemens Ltd', 1, 'SIEM', 'INE003A01024']))).toBe(2)
    const taiwan = list(['TSMC Ltd', 2, '2330', 'TW0002330008'])
    expect(companiesIn(taiwan, list(['TSMC ADR', 1, 'TSM', 'US8740391003']))).toBe(1)
  })

  it('link two names by one code in every order of the funds', () => {
    const three = [
      list(['LVMH MOET HENNESSY', 10, 'MC', 'FR0000121014']),
      list(['LVMH', 8, 'MC', 'FR0000121014']),
      list(['LVMH', 50]),
    ]
    for (const order of orders(three)) {
      expect(companiesIn(...order)).toBe(1)
    }
  })
})

describe('largestCompanies', () => {
  it('adds up the lines of one share, and keeps two classes with their own codes', () => {
    expect(
      largestCompanies(
        list(
          ['ALPHABET INC CLASS A', 3, 'GOOGL'],
          ['ALPHABET INC CLASS C', 2, 'GOOG'],
          ['ALPHABET INC CLASS A', 1, 'GOOGL'],
        ),
      ),
    ).toEqual(list(['ALPHABET INC CLASS A', 4, 'GOOGL'], ['ALPHABET INC CLASS C', 2, 'GOOG']))
  })

  it('stops at the most that is kept, and drops a code that is none', () => {
    const many = Array.from({ length: 400 }, (_, at) => ({ name: `Firm ${at}x`, weight: 0.2 }))
    expect(largestCompanies(many)).toHaveLength(MOST_COMPANIES)
    expect(
      largestCompanies([{ name: 'A'.repeat(200), weight: 1, isin: '-', ticker: '--' }]),
    ).toEqual([{ name: 'A'.repeat(80), weight: 1 }])
    expect(isFundContents(largestCompanies(many))).toBe(true)
  })
})

describe('isFundContents', () => {
  it('refuses anything else', () => {
    for (const value of [
      {},
      [{ name: '', weight: 1 }],
      [{ name: 'A', weight: 0 }],
      [{ name: 'A', weight: 1, note: 'x' }],
      [{ name: 'A', weight: 1, isin: 'x' }],
      list(['A', 60], ['B', 60]),
    ]) {
      expect(isFundContents(value)).toBe(false)
    }
  })
})

describe('readFundFile', () => {
  it('keeps the companies of a list that names no sector the app knows', () => {
    expect(
      readFundFile(
        ['Name,Ticker,Weight,Sector', 'Apple Inc,AAPL,60,-', 'Nvidia Corp,NVDA,40,-'].join('\n'),
      ),
    ).toMatchObject({
      ok: true,
      count: 2,
      share: 100,
      sectors: null,
      countries: null,
      contents: [{ name: 'Apple Inc' }, { name: 'Nvidia Corp' }],
    })
  })

  it('keeps no loans and no fund of a fund', () => {
    expect(
      readFundFile(
        [
          'Name,Weight (%),Sector,Asset Class',
          'US TREASURY 4% 2031,90,Treasuries,Fixed Income',
          'FORD 5% 2030,10,Consumer Cyclical,Fixed Income',
        ].join('\n'),
      ),
    ).toMatchObject({ ok: true, contents: null })
    expect(
      readFundFile(
        [
          'Name,Weight (%),Sector,Asset Class',
          'Master fund,60,,Fund',
          'Shell PLC,40,Energy,Equity',
        ].join('\n'),
      ),
    ).toMatchObject({ contents: [{ name: 'Shell PLC', weight: 40 }] })
  })
})

describe('lookThrough', () => {
  const world = list(
    ['NVIDIA CORP', 6, 'NVDA', 'US67066G1040'],
    ['APPLE INC', 4, 'AAPL'],
    ['BANCO SANTANDER SA', 1, 'SAN'],
  )
  const tech = list(['Nvidia Corp.', 20, 'NVDA'], ['Apple Inc.', 3, 'AAPL'], ['SAP SE', 10, 'SAP'])

  it('adds what is owned directly to what is owned through funds', () => {
    const look = lookThrough(
      [
        holding(1, 'World', 'etf', 'WRLD.DE'),
        holding(2, 'Tech', 'fund'),
        holding(3, 'My Nvidia shares', 'stock', 'NVDA'),
        holding(4, 'Nvidia', 'stock', 'NVD.DE'),
        holding(5, 'Santander', 'stock', 'SAN.MC'),
        holding(6, 'Sanofi', 'stock', 'SAN.PA'),
        holding(7, 'Bonds', 'bond'),
      ],
      values([1, 1000], [2, 500], [3, 50], [4, 70], [5, 10], [6, 20], [7, 9999]),
      new Map([
        [1, world],
        [2, tech],
      ]),
    )
    expect(look.total).toBe(1650)
    expect(look.unread).toEqual([])
    const [nvidia] = look.companies
    expect(nvidia).toMatchObject({ name: 'Nvidia', direct: 70, holdingIds: [1, 2, 4] })
    expect(nvidia?.value).toBeCloseTo(60 + 100 + 70)
    expect(look.companies.map(({ name }) => name)).toEqual([
      'Nvidia',
      'APPLE INC',
      'SAP SE',
      'My Nvidia shares',
      'Sanofi',
      'BANCO SANTANDER SA',
      'Santander',
    ])
    expect(look.overlaps).toEqual([{ holdingIds: [1, 2], share: 9, companies: 2 }])
  })

  it('knows a share by its symbol when the member writes another name', () => {
    const fund = list(
      ['ALPHABET INC CLASS A', 3, 'GOOGL'],
      ['ALPHABET INC CLASS C', 2, 'GOOG'],
      ['BERKSHIRE HATHAWAY INC CLASS B', 1, 'BRKB'],
      ['MERCK & CO INC', 1, 'MRK'],
      ['MERCK', 1, 'MRK'],
    )
    const look = lookThrough(
      [
        holding(1, 'World', 'etf'),
        holding(2, 'Alphabet C', 'stock', 'GOOG'),
        holding(3, 'Berkshire Hathaway B', 'stock', 'BRK-B'),
        holding(4, 'Merck', 'stock', 'MRK'),
        holding(5, 'Merck', 'stock', 'MRK.DE'),
        holding(6, 'Banca Transilvania', 'stock', 'TLV.RO'),
        holding(7, 'My bank', 'stock', 'TLV.RO'),
      ],
      values([1, 100], [2, 60], [3, 50], [4, 40], [5, 30], [6, 20], [7, 1]),
      new Map([[1, fund]]),
    )
    expect(look.companies.map(({ name, value }) => [name, value])).toEqual([
      ['Alphabet C', 65],
      ['Berkshire Hathaway B', 51],
      ['Merck', 41],
      ['Merck', 31],
      ['Banca Transilvania', 21],
    ])
  })

  it('counts no more than the fund is worth, and asks for no file that was read', () => {
    const look = lookThrough(
      [holding(1, 'World', 'etf'), holding(2, 'Bonds', 'fund')],
      values([1, 1010], [2, 500]),
      new Map([
        [1, list(['A', 60], ['B', 41])],
        [2, []],
      ]),
    )
    expect(look.companies.map(({ value }) => Math.round(value))).toEqual([600, 410])
    expect(look).toMatchObject({ compared: 1, unread: [] })
  })

  it('counts one fund in two accounts once, and lends its list by the symbol', () => {
    const look = lookThrough(
      [
        holding(1, 'World', 'etf', 'WRLD.DE'),
        holding(2, 'World again', 'etf', 'wrld.de '),
        holding(3, 'Other', 'fund'),
        holding(4, 'Sold', 'fund'),
      ],
      values([1, 100], [2, 200], [3, 50], [4, null]),
      new Map([[1, world]]),
    )
    expect(look.companies[0]).toMatchObject({ value: 18, direct: 0, holdingIds: [2, 1] })
    expect(look.overlaps).toEqual([])
    expect(look.compared).toBe(1)
    expect(look.unread).toEqual([{ id: 3, name: 'Other', value: 50 }])
  })
})
