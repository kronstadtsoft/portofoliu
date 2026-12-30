import { describe, expect, it } from 'vitest'
import {
  COUNTRY_CODES,
  EXPOSURE_FIELDS,
  type ExposedHolding,
  exposureKeysByLabel,
  exposureLabel,
  exposureOf,
  exposureSplit,
  exposureText,
  isExposure,
  readExposureText,
  SECTOR_KEYS,
  sameShares,
} from '../src/index'

const holding = (id: number, over: Partial<ExposedHolding> = {}): ExposedHolding => ({
  id,
  name: `Holding ${id}`,
  kind: 'etf',
  symbol: null,
  sectors: null,
  countries: null,
  ...over,
})

describe('a list copied from a fund', () => {
  it('reads names in both languages, with either decimal mark', () => {
    expect(
      readExposureText(
        'countries',
        'United States\t62,1%\nJaponia: 6.2\nUK 3.4 %\nHong Kong SAR China 1\nBosnia & Herzegovina 0,1\nOther 5',
      ),
    ).toEqual({ ok: true, shares: { US: 62.1, JP: 6.2, GB: 3.4, HK: 1, BA: 0.1 } })
    expect(
      readExposureText('sectors', 'Information Technology 25.3\nFinancials - 15\nSănătate; 9,5\n'),
    ).toEqual({ ok: true, shares: { technology: 25.3, financials: 15, 'health-care': 9.5 } })
  })

  it('takes one name alone for the whole, and nothing for not known', () => {
    expect(readExposureText('sectors', ' Energy ')).toEqual({ ok: true, shares: { energy: 100 } })
    expect(readExposureText('countries', ' \n ')).toEqual({ ok: true, shares: null })
  })

  it.each([
    ['Wakanda 5', { reason: 'name', line: 'Wakanda 5' }],
    ['Japan\nFrance 5', { reason: 'share', line: 'Japan' }],
    ['Japan 120', { reason: 'share', line: 'Japan 120' }],
    ['Japan 10\njapan 5', { reason: 'repeated', line: 'japan 5' }],
    ['Japan -0.05%', { reason: 'share', line: 'Japan -0.05%' }],
    ['Japan 320 6.2', { reason: 'numbers', line: 'Japan 320 6.2' }],
    ['Japan 6 France 5', { reason: 'share', line: 'Japan 6 France 5' }],
    ['Japan 6.2 +0.3%', { reason: 'numbers', line: 'Japan 6.2 +0.3%' }],
    ['Japan,5,4', { reason: 'numbers', line: 'Japan,5,4' }],
    ['Japan (–0.5%)', { reason: 'share', line: 'Japan (–0.5%)' }],
    ['5 Japan', { reason: 'name', line: '5 Japan' }],
    ['Japan 70\nFrance 40', { reason: 'sum', sum: 110 }],
  ])('refuses %j', (text, refusal) => {
    expect(readExposureText('countries', text)).toEqual({ ok: false, ...refusal })
  })

  it.each([
    [
      'a table with headings and a total',
      'Country\tWeight (%)\nJapan\t6.2\nTotal\t100.02',
      { JP: 6.2 },
    ],
    ['the number under the name', 'Japan\n\n6.2%\nFrance\n2,5%\n', { JP: 6.2, FR: 2.5 }],
    [
      'the weight of the index beside it',
      'Japan 6.2% 5.9%\nFrance\t320\t2.5 %',
      { JP: 6.2, FR: 2.5 },
    ],
    [
      'ranks, brackets and commas',
      '1. Japan (6.2%)\n2) France,2.5\n• Italy – 1',
      { JP: 6.2, FR: 2.5, IT: 1 },
    ],
    ['three decimals', 'United States 62,105\nJapan 5.432%', { US: 62.105, JP: 5.432 }],
    [
      'no zero before the point',
      'Japan .52%\nFrance ,5\nItaly\t.25',
      { JP: 0.52, FR: 0.5, IT: 0.25 },
    ],
    ['countries that are words of a heading', 'IN 3\nBY 1', { IN: 3, BY: 1 }],
    ['cash below zero', 'Japan 6.2\nCash and/or Derivatives -0.05%', { JP: 6.2 }],
    ['two names of one country', 'Japan 6.2\nJP 0.1', { JP: 6.3 }],
    [
      'other spellings',
      'Korea (South) 1\nU.S.A. 2\nThe Netherlands 3\nCôte d’Ivoire 4\nChina mainland 5\nMacau 6',
      { KR: 1, US: 2, NL: 3, CI: 4, CN: 5, MO: 6 },
    ],
  ])('reads %s', (_, text, shares) => {
    expect(readExposureText('countries', text)).toEqual({ ok: true, shares })
  })

  it('reads sectors with a comma in the name', () => {
    expect(
      readExposureText(
        'sectors',
        'Consumer, Cyclical 9\nConsumer, Non-cyclical 6\nTelecom 3\nCommunication Services 4',
      ),
    ).toEqual({
      ok: true,
      shares: { 'consumer-cyclical': 9, 'consumer-staples': 6, communication: 7 },
    })
  })

  it.each(EXPOSURE_FIELDS)('reads each key of %s alone', (field) => {
    for (const { key } of exposureKeysByLabel(field)) {
      expect(readExposureText(field, key)).toEqual({ ok: true, shares: { [key]: 100 } })
    }
  })

  it('tells the same shares from others', () => {
    expect(sameShares({ US: 60, JP: 5 }, { JP: 5, US: 60 })).toBe(true)
    expect(sameShares({ US: 60 }, { US: 61 })).toBe(false)
    expect(sameShares({ US: 60 }, { US: 60, JP: 5 })).toBe(false)
    expect(sameShares(null, null)).toBe(true)
    expect(sameShares({ US: 60 }, null)).toBe(false)
  })

  it('answers long text at once', () => {
    const started = performance.now()
    for (const part of ['a', ' ', '- ', '1', 'a1']) {
      expect(readExposureText('countries', `a${part.repeat(200_000)}!`).ok).toBe(false)
      const line = `Japan ${part.repeat(180).slice(0, 180)}!`
      expect(readExposureText('countries', `${line}\n`.repeat(2000)).ok).toBe(false)
    }
    expect(performance.now() - started).toBeLessThan(2000)
  })

  it('writes back what it can read again', () => {
    const shares = Object.fromEntries(COUNTRY_CODES.map((code) => [code, 0.25]))
    expect(readExposureText('countries', exposureText('countries', shares))).toEqual({
      ok: true,
      shares,
    })
    expect(exposureText('sectors', { energy: 10, 'real-estate': 30.5 })).toBe(
      'Real estate 30.5\nEnergy 10',
    )
  })
})

describe('stored shares', () => {
  it('keeps only known names with shares that fit in the whole', () => {
    expect(isExposure('sectors', { energy: 40, technology: 60.4 })).toBe(true)
    expect(isExposure('sectors', { energy: 40, technology: 62 })).toBe(false)
    expect(isExposure('sectors', { US: 40 })).toBe(false)
    expect(isExposure('countries', { US: 0 })).toBe(false)
    expect(isExposure('countries', [])).toBe(false)
    expect(exposureOf('countries', {})).toBeNull()
    expect(exposureOf('countries', { RO: 100 })).toEqual({ RO: 100 })
  })

  it('names every country', () => {
    expect(COUNTRY_CODES).toHaveLength(249)
    expect(COUNTRY_CODES.filter((code) => exposureLabel('countries', code) === code)).toEqual([])
  })

  it('reads back every name it writes, in both languages', () => {
    for (const locale of ['en', 'ro'] as const) {
      for (const [field, keys] of [
        ['sectors', SECTOR_KEYS],
        ['countries', COUNTRY_CODES],
      ] as const) {
        const unread = keys.filter((key) => {
          const reading = readExposureText(field, exposureText(field, { [key]: 12.5 }, locale))
          return !(reading.ok && reading.shares?.[key] === 12.5)
        })
        expect(unread).toEqual([])
      }
    }
    expect(exposureLabel('countries', 'DE', 'ro')).toBe('Germania')
    expect(exposureKeysByLabel('sectors', 'ro').at(-1)?.label).toBe('Utilități')
  })
})

describe('what the stocks and funds are in', () => {
  it('weighs each holding by its value and says what is not known', () => {
    const split = exposureSplit(
      [
        holding(1, { sectors: { technology: 50, energy: 20 }, countries: { US: 100 } }),
        holding(2, { kind: 'stock', sectors: { energy: 100 } }),
        holding(3, { kind: 'cash' }),
        holding(4),
        holding(5, { kind: 'liability' }),
      ],
      new Map([
        [1, 1000],
        [2, 500],
        [3, 900],
        [4, null],
        [5, 300],
      ]),
    )
    expect(split.total).toBe(1500)
    expect(split.sectors).toEqual({
      parts: [
        { key: 'energy', value: 700 },
        { key: 'technology', value: 500 },
      ],
      unknown: 300,
    })
    expect(split.countries).toEqual({ parts: [{ key: 'US', value: 1000 }], unknown: 500 })
    expect(split.missing).toEqual([{ id: 2, name: 'Holding 2', value: 500, lacks: ['countries'] }])
    expect(split.unvalued).toBe(1)
  })

  it('reads one symbol once, wherever it is described', () => {
    const split = exposureSplit(
      [
        holding(1, { symbol: 'VWCE.DE' }),
        holding(2, { symbol: 'vwce.de', sectors: { energy: 100 }, countries: { US: 100 } }),
      ],
      // The second one is closed, so it has no value in the ledger of today.
      new Map([[1, 100]]),
    )
    expect(split.sectors.parts).toEqual([{ key: 'energy', value: 100 }])
    expect(split.missing).toEqual([])
  })

  it('never counts more than a holding is worth', () => {
    const split = exposureSplit(
      [holding(1, { sectors: { energy: 50.5, technology: 50.5 } })],
      new Map([[1, 200]]),
    )
    expect(split.sectors).toEqual({
      parts: [
        { key: 'energy', value: 100 },
        { key: 'technology', value: 100 },
      ],
      unknown: 0,
    })
  })
})
