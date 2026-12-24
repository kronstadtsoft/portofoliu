import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CmsClient } from '../src/cms'
import { writeMarketHistory } from '../src/marketHistory'

const NOW = new Date('2026-12-24T03:07:00.000Z')

const seconds = (iso: string): number => Date.parse(iso) / 1000

const chart = (currency: string) => ({
  chart: {
    result: [
      {
        meta: { currency, gmtoffset: 32_400 },
        // An exchange nine hours ahead opens its Tuesday late on Monday in UTC.
        timestamp: [seconds('2026-12-21T23:00:00Z'), seconds('2026-12-22T23:00:00Z')],
        indicators: { adjclose: [{ adjclose: [123.456_789, null] }] },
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

const TWO_RATES = { rates: { '2026-12-22': { USD: 1.1, RON: 5 }, '2026-12-23': { USD: 1.2 } } }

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
    expect(written).toContainEqual([7, 'world', { '2026-12-22': 123.4568 }])
    expect(written).toContainEqual([undefined, 'EUR-USD', { '2026-12-22': 1.1, '2026-12-23': 1.2 }])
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
