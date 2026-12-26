import { describe, expect, it } from 'vitest'
import { fakeCms } from './fakes/cms'
import {
  AFTER_THE_CLOSE,
  failed,
  known,
  quoted,
  RUN_CLOCK,
  store,
  TODAY,
  YESTERDAY,
} from './fixtures/stage'

describe('storePrices', () => {
  it('values the holding from the last known row when the whole chain failed', async () => {
    const cms = fakeCms()
    const result = await store(cms, [failed('AAPL')], [known('AAPL', 300, YESTERDAY)])

    expect(cms.prices).toHaveLength(0)
    expect(cms.confirmed).toEqual([])
    expect(result.prices).toEqual([
      {
        symbol: 'AAPL',
        price: 300,
        currency: 'USD',
        fetchedAt: YESTERDAY,
        checkedAt: AFTER_THE_CLOSE,
        source: 'yahoo',
      },
    ])
    expect(result.failed).toBe(1)
    expect(result.resolved).toBe(0)
    expect(result.confirmed).toBe(0)
    expect(result.logs[0]?.ok).toBe(false)
  })

  it('drops the symbol entirely when the chain failed and nothing is stored', async () => {
    const result = await store(fakeCms(), [failed('NOPE')])

    expect(result.prices).toEqual([])
    expect(result.logs).toHaveLength(1)
  })

  it('counts a held symbol that has never had a stored price apart from an outage', async () => {
    const result = await store(fakeCms(), [failed('NOPE')])

    expect(result.failed).toBe(0)
    expect(result.heldNeverResolved).toBe(1)
    expect(result.neverResolved).toEqual(['NOPE'])
  })

  it('stamps a newer quote with its trade time and the run clock', async () => {
    const cms = fakeCms()
    const result = await store(cms, [quoted('AAPL', 310, TODAY)], [known('AAPL', 300, YESTERDAY)])

    expect(cms.prices).toEqual([
      {
        symbol: 'AAPL',
        price: 310,
        currency: 'USD',
        source: 'yahoo',
        fetchedAt: TODAY,
        checkedAt: RUN_CLOCK,
      },
    ])
    expect(cms.confirmed).toEqual([])
    expect(result.written).toBe(1)
    expect(result.confirmed).toBe(0)
    expect(result.prices[0]?.price).toBe(310)
  })

  it('rejects a quote more than five times the last known price', async () => {
    const cms = fakeCms()
    const result = await store(
      cms,
      [quoted('VOD.L', 117.85, TODAY, 'GBP')],
      [known('VOD.L', 1.1785, YESTERDAY, 'GBP')],
    )

    expect(cms.prices).toHaveLength(0)
    expect(result.written).toBe(0)
    expect(result.rejected).toBe(1)
    expect(result.logs[0]?.message).toContain('magnitude-anomaly')
    expect(result.errors[0]).toContain('magnitude-anomaly')
    expect(result.prices[0]?.price).toBe(1.1785)
  })

  it('accepts a jump the ratio of a split since the stored row explains, and records the split', async () => {
    const cms = fakeCms()
    const split = { at: '2026-07-31T23:00:00.000Z', ratio: 10 }
    const result = await store(
      cms,
      [quoted('NVDA', 120, TODAY, 'USD', 'yahoo', [split])],
      [known('NVDA', 1200, YESTERDAY)],
    )

    expect(result.rejected).toBe(0)
    expect(cms.prices).toEqual([
      expect.objectContaining({ price: 120, splitAt: split.at, splitRatio: 10 }),
    ])
    expect(result.splits).toEqual(new Map([['NVDA', split.at]]))
  })

  it('still rejects the jump when the split predates the stored row or does not explain it', async () => {
    for (const split of [
      { at: '2026-07-30T23:00:00.000Z', ratio: 10 },
      { at: '2026-07-31T23:00:00.000Z', ratio: 1.5 },
    ]) {
      const cms = fakeCms()
      const result = await store(
        cms,
        [quoted('NVDA', 120, TODAY, 'USD', 'yahoo', [split])],
        [known('NVDA', 1200, YESTERDAY)],
      )

      expect(result.rejected).toBe(1)
      expect(cms.prices).toEqual([])
    }
  })

  it('does not count a rejected quote as a confirmation, even at the stored trade time', async () => {
    const cms = fakeCms()
    const result = await store(
      cms,
      [quoted('VOD.L', 117.85, YESTERDAY, 'GBP', 'cnbc')],
      [known('VOD.L', 1.1785, YESTERDAY, 'GBP')],
    )

    expect(cms.confirmed).toEqual([])
    expect(result.rejected).toBe(1)
    expect(result.prices[0]?.checkedAt).toBe(AFTER_THE_CLOSE)
  })

  it('rejects a collapse of more than five times as well', async () => {
    const cms = fakeCms()
    const result = await store(
      cms,
      [quoted('VOD.L', 1.1785, TODAY, 'GBP')],
      [known('VOD.L', 117.85, YESTERDAY, 'GBP')],
    )

    expect(result.rejected).toBe(1)
    expect(cms.prices).toHaveLength(0)
  })

  it('rejects a 100x drop disguised as a currency change, with or without FX rates', async () => {
    const eurGbp = [
      {
        base: 'EUR' as const,
        quote: 'GBP' as const,
        rate: 0.85,
        fetchedAt: YESTERDAY,
        checkedAt: AFTER_THE_CLOSE,
      },
    ]

    for (const fxRates of [[], eurGbp]) {
      const cms = fakeCms()
      const result = await store(
        cms,
        [quoted('VOD.L', 1.1785, TODAY, 'EUR')],
        [known('VOD.L', 117.85, YESTERDAY, 'GBP')],
        undefined,
        fxRates,
      )

      expect(result.rejected).toBe(1)
      expect(cms.prices).toHaveLength(0)
      expect(result.fresh.has('VOD.L')).toBe(false)
    }
  })

  it('allows a genuine primary relisting currency change when FX-converted price is within bounds', async () => {
    const cms = fakeCms()
    const eurGbp = [
      {
        base: 'EUR' as const,
        quote: 'GBP' as const,
        rate: 0.85,
        fetchedAt: YESTERDAY,
        checkedAt: AFTER_THE_CLOSE,
      },
    ]
    const result = await store(
      cms,
      [quoted('VOD.L', 117, TODAY, 'EUR')],
      [known('VOD.L', 100, YESTERDAY, 'GBP')],
      undefined,
      eurGbp,
    )

    expect(result.rejected).toBe(0)
    expect(cms.prices).toHaveLength(1)
    expect(result.fresh.get('VOD.L')?.currency).toBe('EUR')
  })

  it('keeps a routine move inside the guard', async () => {
    const cms = fakeCms()
    const result = await store(cms, [quoted('AAPL', 330, TODAY)], [known('AAPL', 300, YESTERDAY)])

    expect(result.rejected).toBe(0)
    expect(result.written).toBe(1)
  })

  it('falls back to the stored row when the CMS refuses the write', async () => {
    const cms = fakeCms({ failCreatePrice: true })
    const result = await store(cms, [quoted('AAPL', 310, TODAY)], [known('AAPL', 300, YESTERDAY)])

    expect(result.written).toBe(0)
    expect(result.prices[0]?.price).toBe(300)
    expect(result.prices[0]?.checkedAt).toBe(AFTER_THE_CLOSE)
    expect(result.errors[0]).toContain('price write for AAPL')
  })

  it('counts an unresolvable watch-only symbol apart from the held ones', async () => {
    const result = await store(fakeCms(), [failed('ASML')])

    expect(result.failed).toBe(0)
    expect(result.watchedFailed).toBe(1)
    expect(result.logs).toHaveLength(1)
  })

  it('still counts a held symbol whose stored price failed today', async () => {
    const result = await store(
      fakeCms(),
      [failed('AAPL'), failed('ASML')],
      [known('AAPL', 300, YESTERDAY)],
    )

    expect(result.failed).toBe(1)
    expect(result.heldNeverResolved).toBe(0)
    expect(result.watchedFailed).toBe(1)
  })

  it('isolates watch-only conflicts into watchedFailed so they never increment quotesRejected or errors', async () => {
    const cms = fakeCms()
    const result = await store(
      cms,
      [quoted('ASML', 9000, TODAY, 'EUR')],
      [known('ASML', 900, YESTERDAY, 'EUR')],
    )

    expect(cms.prices).toHaveLength(0)
    expect(result.rejected).toBe(0)
    expect(result.watchedFailed).toBe(1)
    expect(result.errors).toEqual([])
    expect(result.logs[0]?.message).toContain('magnitude-anomaly')
  })

  it('preserves stored splitAt when a fallback confirms an unchanged quote without split metadata', async () => {
    const cms = fakeCms()
    const splitAt = '2026-07-31T13:30:00.000Z'
    const storedWithSplit = {
      ...known('NVDA', 120, YESTERDAY, 'USD'),
      splitAt,
    }
    const result = await store(
      cms,
      [quoted('NVDA', 120, YESTERDAY, 'USD', 'cnbc')],
      [storedWithSplit],
    )

    expect(result.confirmed).toBe(1)
    expect(result.fresh.has('NVDA')).toBe(true)
    expect(result.splits.get('NVDA')).toBe(splitAt)
  })

  it('carries forward recent stored splitAt and splitRatio when a newer fallback write has no split metadata', async () => {
    const cms = fakeCms()
    const splitAt = '2026-07-31T13:30:00.000Z'
    const storedWithSplit = {
      ...known('NVDA', 120, YESTERDAY, 'USD'),
      splitAt,
      splitRatio: 10,
    }
    const result = await store(
      cms,
      [quoted('NVDA', 121.5, TODAY, 'USD', 'cnbc')],
      [storedWithSplit],
    )

    expect(result.written).toBe(1)
    expect(result.splits.get('NVDA')).toBe(splitAt)
    expect(cms.prices[0]).toMatchObject({
      symbol: 'NVDA',
      price: 121.5,
      source: 'cnbc',
      splitAt,
      splitRatio: 10,
    })
  })

  it('keeps a dividend for the weeks until it is paid, and takes a newer one', async () => {
    const stored = (dividendDay: string) => ({
      ...known('KO', 70, YESTERDAY, 'USD'),
      dividendDay,
      dividendAmount: 0.51,
    })
    const plain = quoted('KO', 71, TODAY, 'USD')
    const written = async (quote: typeof plain, dividendDay: string) => {
      const cms = fakeCms()
      await store(cms, [quote], [stored(dividendDay)])
      return cms.prices[0]
    }
    const daysAgo = (days: number): string =>
      `${new Date(Date.parse(TODAY) - days * 86_400_000).toISOString().slice(0, 10)}T00:00:00.000Z`

    expect(await written(plain, daysAgo(60))).toMatchObject({
      dividendDay: daysAgo(60),
      dividendAmount: 0.51,
    })
    expect(await written(plain, daysAgo(110))).not.toHaveProperty('dividendDay')

    const day = daysAgo(1).slice(0, 10)
    const newer = {
      ...plain,
      quote: plain.quote === null ? null : { ...plain.quote, dividend: { day, amount: null } },
    }
    const row = await written(newer, daysAgo(60))
    expect(row).toMatchObject({ dividendDay: daysAgo(1) })
    expect(row).not.toHaveProperty('dividendAmount')

    const split = quoted('KO', 35.5, TODAY, 'USD', 'yahoo', [
      { at: `${daysAgo(1).slice(0, 10)}T13:30:00.000Z`, ratio: 2 },
    ])
    const afterSplit = await written(split, daysAgo(60))
    expect(afterSplit).toMatchObject({ dividendDay: daysAgo(60), splitRatio: 2 })
    expect(afterSplit).not.toHaveProperty('dividendAmount')
  })

  it('drops the amount of a kept dividend when the price changes its currency', async () => {
    const cms = fakeCms()
    const rate = {
      base: 'EUR',
      quote: 'USD',
      rate: 1.1,
      fetchedAt: TODAY,
      checkedAt: TODAY,
    } as const
    const dividendDay = `${YESTERDAY.slice(0, 10)}T00:00:00.000Z`
    await store(
      cms,
      [quoted('KO', 100, TODAY, 'EUR')],
      [{ ...known('KO', 110, YESTERDAY, 'USD'), dividendDay, dividendAmount: 2 }],
      undefined,
      [rate],
    )

    expect(cms.prices[0]).toMatchObject({ currency: 'EUR', dividendDay })
    expect(cms.prices[0]).not.toHaveProperty('dividendAmount')
  })
})
