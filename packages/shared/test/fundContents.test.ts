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

describe('largestCompanies', () => {
  it('adds up the classes of shares of one company, as each fund house prints them', () => {
    for (const names of [
      ['ALPHABET INC CLASS A', 'ALPHABET INC CLASS C'],
      ['Alphabet Inc-CL A', 'Alphabet, Inc. Class C'],
      ['Novo Nordisk A/S Class B', 'NOVO NORDISK AS'],
      ['The Coca-Cola Co.', 'COCA COLA COMPANY'],
      ['Amazon.com Inc.', 'AMAZON COM INC'],
      ['Sanofi S.A.', 'SANOFI SA'],
    ]) {
      expect(largestCompanies(names.map((name) => ({ name, weight: 2 })))).toEqual([
        { name: names[0], weight: 4 },
      ])
    }
  })

  it('keeps companies apart whose names only look alike', () => {
    const apart = list(
      ['Banco Santander SA', 3, 'SAN'],
      ['Sanofi SA', 2, 'SAN'],
      ['AB', 1.5],
      ['A', 1.4],
      ['B', 1.3],
      ['Vitamin C', 1.2],
      ['Vitamin', 1.1],
      ['腾讯控股', 1],
      ['阿里巴巴', 0.9],
    )
    expect(largestCompanies(apart)).toEqual(apart)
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

  it('knows a company by its code when two houses print two names', () => {
    const look = lookThrough(
      [holding(1, 'A', 'etf'), holding(2, 'B', 'etf'), holding(3, 'C', 'etf')],
      values([1, 100], [2, 90], [3, 80]),
      new Map([
        [1, list(['LVMH MOET HENNESSY', 10, 'MC', 'FR0000121014'])],
        [2, list(['LVMH', 8, 'MC', 'FR0000121014'])],
        [3, list(['LVMH', 50])],
      ]),
    )
    expect(look.companies).toHaveLength(1)
    expect(look.overlaps.map(({ share }) => share)).toEqual([10, 8, 8])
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
