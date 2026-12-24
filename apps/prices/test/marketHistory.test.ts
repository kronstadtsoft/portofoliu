import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

interface Sent {
  readonly method: string
  readonly path: string
  readonly body: unknown
}

let sent: Sent[]
let asked: string[]
let sources: (url: string) => Response

const cms = {
  fetch: (url: string, init: RequestInit) => {
    const { pathname, search } = new URL(url)
    const method = init.method ?? 'GET'
    if (method === 'GET') {
      asked.push(search)
      return Promise.resolve(Response.json({ docs: [{ id: 7, series: 'world' }] }))
    }
    sent.push({ method, path: pathname, body: JSON.parse(String(init.body)) })
    return Promise.resolve(Response.json({ doc: { id: 1 } }))
  },
} as unknown as Fetcher

beforeEach(() => {
  sent = []
  asked = []
  vi.stubGlobal('fetch', (input: unknown) => Promise.resolve(sources(String(input))))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('writeMarketHistory', () => {
  it('writes each index and rate, over the row that is there', async () => {
    sources = (url) =>
      url.includes('frankfurter')
        ? Response.json({
            rates: { '2026-12-22': { USD: 1.1, XXX: 2 }, '2026-12-23': { USD: 1.2 } },
          })
        : Response.json(
            chart(url.includes('SP500TR') ? 'USD' : url.includes('.RO') ? 'RON' : 'EUR'),
          )

    const result = await writeMarketHistory(cms, 'key', NOW)

    expect(result).toEqual({
      written: ['all-world', 'world', 'sp500', 'bet', 'EUR-USD'],
      missing: [],
    })
    expect(asked).toEqual(['?depth=0&limit=100&select[series]=true'])
    expect(sent).toHaveLength(5)
    expect(sent).toContainEqual({
      method: 'PATCH',
      path: '/api/market-history/7',
      body: { series: 'world', days: { '2026-12-22': 123.4568 } },
    })
    expect(sent).toContainEqual({
      method: 'POST',
      path: '/api/market-history',
      body: { series: 'EUR-USD', days: { '2026-12-22': 1.1, '2026-12-23': 1.2 } },
    })
  })

  it('leaves the row of an index that fails or changed its currency as it was', async () => {
    sources = (url) =>
      url.includes('IWDA')
        ? new Response('busy', { status: 429 })
        : url.includes('frankfurter')
          ? Response.json({ rates: { '2026-12-22': { USD: 1.1 } } })
          : Response.json(chart('EUR'))

    const result = await writeMarketHistory(cms, 'key', NOW)

    expect(result.missing).toEqual(['world', 'sp500', 'bet'])
    expect(sent.map(({ body }) => body)).toEqual([
      expect.objectContaining({ series: 'all-world' }),
      expect.objectContaining({ series: 'EUR-USD' }),
    ])
  })

  it('fails the chore when no source answers at all', async () => {
    sources = () => new Response('down', { status: 503 })

    await expect(writeMarketHistory(cms, 'key', NOW)).rejects.toThrow('no source answered')
    expect(sent).toEqual([])
  })
})
