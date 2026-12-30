import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CmsClient } from '../src/cms'
import { writePriceHistories } from '../src/priceHistory'

const NOW = new Date('2026-12-24T03:07:00.000Z')

const DAY = 86_400

const seconds = (iso: string): number => Date.parse(iso) / 1000

/** Closes for some days up to yesterday, `step` days apart. */
const chart = (
  count: number,
  {
    step = 1,
    currency = 'EUR',
    since = '2000-01-03',
    symbol,
  }: { step?: number; currency?: string; since?: string | null; symbol?: string } = {},
) => {
  const times = Array.from(
    { length: count },
    (_, index) => seconds('2026-12-23T09:00:00Z') - index * step * DAY,
  )
  return {
    chart: {
      result: [
        {
          meta: {
            currency,
            symbol,
            gmtoffset: 0,
            ...(since === null ? {} : { firstTradeDate: seconds(`${since}T09:00:00Z`) }),
          },
          timestamp: times,
          indicators: {
            quote: [{ close: times.map(() => 250) }],
            adjclose: [{ adjclose: times.map(() => 1) }],
          },
        },
      ],
    },
  }
}

const TEN_YEARS = 3660

type Written = Parameters<CmsClient['writePriceHistory']>

const run = async (
  held: readonly string[],
  answers: Readonly<Record<string, unknown>>,
  stored: readonly { id: number; symbol: string }[] = [],
  write: (...row: Written) => Promise<void> = () => Promise.resolve(),
) => {
  const asked: string[] = []
  const written: Written[] = []
  vi.stubGlobal('fetch', (input: unknown) => {
    const symbol = decodeURIComponent(new URL(String(input)).pathname.split('/').at(-1) ?? '')
    asked.push(symbol)
    return Promise.resolve(
      answers[symbol] === 'busy'
        ? new Response('', { status: 429 })
        : Response.json(answers[symbol] ?? {}),
    )
  })
  const result = await writePriceHistories(
    {
      listHeldSymbols: () => Promise.resolve(held),
      listPriceHistories: () => Promise.resolve(stored),
      writePriceHistory: async (...row) => {
        await write(...row)
        written.push(row)
      },
    },
    NOW,
    0,
  )
  return { asked, written, result }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('writePriceHistories', () => {
  it('writes the closes without dividends taken out, new symbols first', async () => {
    const { asked, written, result } = await run(
      ['OLD.DE', 'NEW.L', 'XAU', 'R3012A.RO'],
      { 'OLD.DE': chart(TEN_YEARS), 'NEW.L': chart(TEN_YEARS, { currency: 'GBp' }) },
      [
        { id: 4, symbol: 'SOLD-OUT' },
        { id: 7, symbol: 'OLD.DE' },
      ],
    )

    // Gold and a bond of the state have no daily prices at Yahoo, and nobody holds SOLD-OUT.
    expect(asked).toEqual(['NEW.L', 'OLD.DE'])
    expect(written.map(([id, { symbol, currency }]) => [id, symbol, currency])).toEqual([
      [undefined, 'NEW.L', 'GBP'],
      [7, 'OLD.DE', 'EUR'],
    ])
    expect(written[0]?.[1].days['2026-12-23']).toBe(2.5)
    expect(result).toEqual({ written: 2, missing: [], waiting: 0 })
  })

  it('keeps the dividends, without an amount for a price in pence', async () => {
    const paying = (currency: string) => {
      const answer = chart(TEN_YEARS, { currency })
      const events = {
        dividends: { a: { date: seconds('2026-06-11T09:00:00Z'), amount: 1.5 } },
      }
      return {
        chart: {
          result: answer.chart.result.map((one) => ({
            ...one,
            meta: { ...one.meta, regularMarketPrice: 250 },
            events,
          })),
        },
      }
    }
    const { written } = await run(['A.DE', 'B.L', 'C.DE'], {
      'A.DE': paying('EUR'),
      'B.L': paying('GBp'),
      'C.DE': chart(TEN_YEARS),
    })

    const payouts = new Map(written.map(([, row]) => [row.symbol, row.payouts]))
    expect(Object.fromEntries(payouts)).toEqual({
      'A.DE': { '2026-06-11': 1.5 },
      'B.L': { '2026-06-11': null },
      'C.DE': {},
    })
  })

  it('takes a young share, and refuses a short, weekly or old answer', async () => {
    const { written, result } = await run(['YOUNG', 'SHORT', 'WEEKLY', 'EMPTY'], {
      YOUNG: chart(100, { since: '2026-09-14' }),
      SHORT: chart(100),
      WEEKLY: chart(520, { step: 7 }),
    })

    expect(written.map(([, { symbol }]) => symbol)).toEqual(['YOUNG'])
    expect([...result.missing].sort()).toEqual(['EMPTY', 'SHORT', 'WEEKLY'])
  })

  it('refuses a short answer for an old share, or one that may be, and another symbol', async () => {
    const { written, result } = await run(['OLD', 'UNSURE', 'OTHER', 'LONG'], {
      OLD: chart(30, { since: '1962-01-02' }),
      UNSURE: chart(30, { since: null }),
      OTHER: chart(TEN_YEARS, { symbol: 'ELSE' }),
      LONG: chart(TEN_YEARS, { since: '1962-01-02', symbol: 'long' }),
    })

    expect(written.map(([, { symbol }]) => symbol)).toEqual(['LONG'])
    expect([...result.missing].sort()).toEqual(['OLD', 'OTHER', 'UNSURE'])
  })

  it('stops when the source refuses more, and leaves the rest for the next night', async () => {
    const { asked, result } = await run(['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX'], {
      ONE: chart(TEN_YEARS),
      TWO: 'busy',
    })

    expect(asked).not.toContain('SIX')
    expect(result).toMatchObject({ written: 1 })
    expect(result.waiting).toBeGreaterThan(0)
  })

  it('keeps a part of the night for symbols that have a history', async () => {
    const without = Array.from({ length: 300 }, (_, index) => `NONE${index}`)
    const { asked, written } = await run([...without, 'GOOD'], { GOOD: chart(TEN_YEARS) }, [
      { id: 3, symbol: 'GOOD' },
    ])

    expect(asked).toHaveLength(250)
    expect(written).toHaveLength(1)
  })

  it('goes on after one symbol cannot be written', async () => {
    const { written, result } = await run(
      ['ONE', 'TWO'],
      { ONE: chart(TEN_YEARS), TWO: chart(TEN_YEARS) },
      [],
      (_, { symbol }) =>
        symbol === 'ONE' ? Promise.reject(new Error('too slow')) : Promise.resolve(),
    )

    expect(written).toHaveLength(1)
    expect(result.missing).toEqual(['ONE'])
  })

  it('fails when no symbol had an answer, and not when nothing is held', async () => {
    await expect(run(['ONE'], {})).rejects.toThrow('no daily price history')
    await expect(run([], {})).resolves.toMatchObject({ result: { written: 0 } })
  })
})
