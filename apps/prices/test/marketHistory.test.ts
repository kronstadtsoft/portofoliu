import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CmsClient } from '../src/cms'
import { writeMarketHistory } from '../src/marketHistory'
import { yearsOfRates } from './fakes/frankfurter'

const NOW = new Date('2026-12-24T03:07:00.000Z')

const seconds = (iso: string): number => Date.parse(iso) / 1000

const CLOSE = 123.456_789

const DAY = 86_400

/** Six years of days, the latest first, `step` days apart. */
const opensEvery = (step: number): number[] =>
  Array.from(
    { length: Math.floor(2200 / step) },
    (_, index) => seconds('2026-12-22T23:00:00Z') - index * step * DAY,
  )

const chart = (currency: string, opens = opensEvery(1)) => ({
  chart: {
    result: [
      {
        meta: { currency, gmtoffset: 32_400 },
        // An exchange nine hours ahead opens its Tuesday late on Monday in UTC.
        timestamp: opens,
        indicators: { adjclose: [{ adjclose: opens.map((_, i) => (i === 0 ? null : CLOSE)) }] },
      },
    ],
  },
})

type Written = Parameters<CmsClient['writeHistory']>

let written: Written[]
let sources: (url: string) => Response

const cms = {
  listHistoryIds: () => Promise.resolve(new Map([['world', 7]])),
  writeHistory: (...row: Written) => {
    written.push(row)
    return Promise.resolve()
  },
}

const TWO_RATES = yearsOfRates({ USD: 1.1, RON: 5 }, NOW.getTime())

beforeEach(() => {
  written = []
  vi.stubGlobal('fetch', (input: unknown) => Promise.resolve(sources(String(input))))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('writeMarketHistory', () => {
  it('writes each index and rate, over the row that is there', async () => {
    const asked: string[] = []
    sources = (url) => {
      asked.push(url)
      return url.includes('frankfurter')
        ? Response.json(TWO_RATES)
        : Response.json(
            chart(url.includes('SP500TR') ? 'USD' : url.includes('.RO') ? 'RON' : 'EUR'),
          )
    }

    const result = await writeMarketHistory(cms, NOW)

    expect(asked).toContainEqual(expect.stringMatching(/v1\/2016-12-1\d\.\.\?symbols=USD,GBP,/u))
    expect(result.written).toEqual(['all-world', 'world', 'sp500', 'bet', 'EUR-USD', 'EUR-RON'])
    expect(written).toHaveLength(6)
    const [id, , world] = written.find(([, series]) => series === 'world') ?? []
    expect(id).toBe(7)
    expect(world).toMatchObject({ '2026-12-21': 123.4568, '2026-12-22': 123.4568 })
    expect(world).not.toHaveProperty('2026-12-23')
    const [none, , rates] = written.find(([, series]) => series === 'EUR-USD') ?? []
    expect(none).toBeUndefined()
    expect(rates).toMatchObject({ '2026-12-21': 1.1, '2026-12-22': 1.1 })
  })

  it('leaves a row as it was when its source fails or changed currency, and names it', async () => {
    sources = (url) =>
      url.includes('IWDA')
        ? new Response('busy', { status: 429 })
        : url.includes('frankfurter')
          ? Response.json(TWO_RATES)
          : Response.json(chart('EUR'))

    const result = await writeMarketHistory(cms, NOW)

    expect(result.missing).toEqual(expect.arrayContaining(['world', 'sp500', 'bet', 'EUR-GBP']))
    expect(written.map(([, series]) => series)).toEqual(['all-world', 'EUR-USD', 'EUR-RON'])
  })

  it.each([
    ['only the last days', opensEvery(1).slice(0, 3)],
    ['a value for each week', opensEvery(7)],
    ['nothing from the last weeks', opensEvery(1).slice(20)],
  ])('keeps the row when a source answers with %s', async (_, opens) => {
    sources = (url) =>
      url.includes('frankfurter')
        ? Response.json(TWO_RATES)
        : Response.json(chart('EUR', url.includes('IWDA') ? opens : undefined))

    const { missing } = await writeMarketHistory(cms, NOW)

    expect(missing).toContain('world')
    expect(written.map(([, series]) => series)).not.toContain('world')
  })

  it('names the rates that are missing when only the indexes answer', async () => {
    sources = (url) =>
      url.includes('frankfurter')
        ? new Response('down', { status: 503 })
        : Response.json(chart('EUR'))

    const { missing } = await writeMarketHistory(cms, NOW)

    expect(missing).toEqual(expect.arrayContaining(['EUR-USD', 'EUR-RON']))
  })

  it('fails the chore when no source answers at all', async () => {
    sources = () => new Response('down', { status: 503 })

    await expect(writeMarketHistory(cms, NOW)).rejects.toThrow('no source answered')
    expect(written).toEqual([])
  })
})
