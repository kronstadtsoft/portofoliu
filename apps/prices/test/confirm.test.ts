import { describe, expect, it } from 'vitest'
import { fakeCms } from './fakes/cms'
import {
  AFTER_THE_CLOSE,
  known,
  quoted,
  RUN_CLOCK,
  store,
  windowsFor,
  YESTERDAY,
} from './fixtures/stage'

describe('confirming a stored price', () => {
  it('confirms the stored row when the market is closed and the quote has not moved', async () => {
    const cms = fakeCms()
    const result = await store(
      cms,
      [quoted('AAPL', 300, YESTERDAY)],
      [known('AAPL', 300, YESTERDAY)],
    )

    expect(cms.prices).toHaveLength(0)
    expect(cms.confirmed).toEqual([{ collection: 'prices', ids: [42], checkedAt: RUN_CLOCK }])
    expect(result.prices).toEqual([
      {
        symbol: 'AAPL',
        price: 300,
        currency: 'USD',
        fetchedAt: YESTERDAY,
        checkedAt: RUN_CLOCK,
        source: 'yahoo',
      },
    ])
    expect(result.written).toBe(0)
    expect(result.confirmed).toBe(1)
    expect(result.resolved).toBe(1)
    expect(result.logs).toEqual([])
  })

  it('does not confirm the stored row at its own trade time when the price differs past tolerance', async () => {
    const cms = fakeCms()
    const result = await store(
      cms,
      [quoted('AAPL', 510, YESTERDAY)],
      [known('AAPL', 300, YESTERDAY)],
    )

    expect(cms.confirmed).toEqual([])
    expect(result.confirmed).toBe(0)
    expect(result.rejected).toBe(1)
    expect(result.fresh.has('AAPL')).toBe(false)
    expect(result.prices[0]?.price).toBe(300)
    expect(result.prices[0]?.checkedAt).toBe(AFTER_THE_CLOSE)
    expect(result.logs[0]?.message).toBe(
      'not confirmed — yahoo answered 510 USD at 2026-07-31T20:00:00.000Z, stored 300 USD at 2026-07-31T20:00:00.000Z',
    )
  })

  it('confirms the stored row at its own trade time when the price agrees within half a percent', async () => {
    const cms = fakeCms()
    const result = await store(
      cms,
      [quoted('AAPL', 301, YESTERDAY)],
      [known('AAPL', 300, YESTERDAY)],
    )

    expect(cms.confirmed).toEqual([{ collection: 'prices', ids: [42], checkedAt: RUN_CLOCK }])
    expect(result.fresh.has('AAPL')).toBe(true)
    expect(result.prices[0]?.price).toBe(300)
  })

  it('confirms the stored row when an older quote is within half a percent of it', async () => {
    const cms = fakeCms()
    const older = quoted('AAPL', 299, '2026-07-31T19:30:00.000Z', 'USD', 'cnbc')
    const result = await store(cms, [older], [known('AAPL', 300, YESTERDAY)])

    expect(cms.prices).toHaveLength(0)
    expect(cms.confirmed).toEqual([{ collection: 'prices', ids: [42], checkedAt: RUN_CLOCK }])
    expect(result.prices[0]?.price).toBe(300)
    expect(result.prices[0]?.fetchedAt).toBe(YESTERDAY)
    expect(result.logs).toEqual([])
  })

  it('confirms nothing and logs both figures when an older quote is 70% away', async () => {
    const cms = fakeCms()
    const older = quoted('AAPL', 510, '2026-07-31T19:30:00.000Z')
    const result = await store(cms, [older], [known('AAPL', 300, YESTERDAY)])

    expect(cms.prices).toHaveLength(0)
    expect(cms.confirmed).toEqual([])
    expect(result.confirmed).toBe(0)
    expect(result.prices[0]?.checkedAt).toBe(AFTER_THE_CLOSE)
    expect(result.errors).toEqual([])
    expect(result.logs).toEqual([
      {
        symbol: 'AAPL',
        source: 'yahoo',
        ok: false,
        message:
          'not confirmed — yahoo answered 510 USD at 2026-07-31T19:30:00.000Z, stored 300 USD at 2026-07-31T20:00:00.000Z',
        at: RUN_CLOCK,
      },
    ])
  })

  it('does not confirm an answer in another currency, even at the stored trade time', async () => {
    const cms = fakeCms()
    const result = await store(
      cms,
      [quoted('VOD.L', 1.18, YESTERDAY, 'EUR')],
      [known('VOD.L', 1.18, YESTERDAY, 'GBP')],
    )

    expect(cms.confirmed).toEqual([])
    expect(result.logs[0]?.message).toBe(
      'not confirmed — yahoo answered 1.18 EUR at 2026-07-31T20:00:00.000Z, stored 1.18 GBP at 2026-07-31T20:00:00.000Z',
    )
  })

  it('confirms every unchanged symbol of a run in one request', async () => {
    const cms = fakeCms()
    const result = await store(
      cms,
      [quoted('AAPL', 300, YESTERDAY), quoted('VOD.L', 1.18, YESTERDAY, 'GBP')],
      [known('AAPL', 300, YESTERDAY), known('VOD.L', 1.18, YESTERDAY, 'GBP', AFTER_THE_CLOSE, 43)],
    )

    expect(cms.confirmed).toEqual([{ collection: 'prices', ids: [42, 43], checkedAt: RUN_CLOCK }])
    expect(result.confirmed).toBe(2)
  })

  it('leaves a row confirmed ten minutes ago alone under a 120-minute threshold', async () => {
    const cms = fakeCms()
    const recent = known('AAPL', 300, YESTERDAY, 'USD', '2026-08-01T00:50:00.000Z')
    const result = await store(cms, [quoted('AAPL', 300, YESTERDAY)], [recent])

    expect(cms.confirmed).toEqual([])
    expect(result.confirmed).toBe(0)
    expect(result.prices[0]?.checkedAt).toBe('2026-08-01T00:50:00.000Z')
  })

  it('confirms a row last confirmed forty minutes ago under a 120-minute threshold', async () => {
    const cms = fakeCms()
    const due = known('AAPL', 300, YESTERDAY, 'USD', '2026-08-01T00:20:00.000Z')
    const result = await store(cms, [quoted('AAPL', 300, YESTERDAY)], [due])

    expect(cms.confirmed).toEqual([{ collection: 'prices', ids: [42], checkedAt: RUN_CLOCK }])
    expect(result.prices[0]?.checkedAt).toBe(RUN_CLOCK)
  })

  it('confirms on the strictest threshold among the accounts that price the symbol', async () => {
    const cms = fakeCms()
    const twentyMinutesAgo = known('AAPL', 300, YESTERDAY, 'USD', '2026-08-01T00:40:00.000Z')
    await store(cms, [quoted('AAPL', 300, YESTERDAY)], [twentyMinutesAgo], windowsFor(120, 40))

    expect(cms.confirmed).toEqual([{ collection: 'prices', ids: [42], checkedAt: RUN_CLOCK }])
  })

  it('keeps the earlier confirmation and says why when the confirmation write fails', async () => {
    const cms = fakeCms({ failConfirm: true })
    const result = await store(
      cms,
      [quoted('AAPL', 300, YESTERDAY)],
      [known('AAPL', 300, YESTERDAY)],
    )

    expect(result.prices[0]?.checkedAt).toBe(AFTER_THE_CLOSE)
    expect(result.confirmed).toBe(0)
    expect(result.errors).toEqual(['prices confirmation for AAPL: the CMS answered 500'])
    expect(result.logs).toEqual([
      {
        symbol: 'AAPL',
        source: 'yahoo',
        ok: false,
        message: 'confirmation rejected — the CMS answered 500',
        at: RUN_CLOCK,
      },
    ])
  })

  it('keeps the confirmations of the batch that was written when a later batch fails', async () => {
    const cms = fakeCms({ failConfirmCall: 2 })
    const symbols = Array.from(
      { length: 60 },
      (_, index) => `S${String(index + 1).padStart(3, '0')}`,
    )
    const result = await store(
      cms,
      symbols.map((symbol) => quoted(symbol, 300, YESTERDAY)),
      symbols.map((symbol, index) =>
        known(symbol, 300, YESTERDAY, 'USD', AFTER_THE_CLOSE, index + 1),
      ),
    )
    const checkedAtOf = (symbol: string) =>
      result.prices.find((price) => price.symbol === symbol)?.checkedAt

    expect(cms.confirmed.map((call) => [call.ids.length, call.ids[0], call.ids.at(-1)])).toEqual([
      [50, 1, 50],
    ])
    expect(result.confirmed).toBe(50)
    expect(['S001', 'S050', 'S051', 'S060'].map(checkedAtOf)).toEqual([
      RUN_CLOCK,
      RUN_CLOCK,
      AFTER_THE_CLOSE,
      AFTER_THE_CLOSE,
    ])
    expect(result.logs.map((log) => log.symbol)).toEqual([
      'S051',
      'S052',
      'S053',
      'S054',
      'S055',
      'S056',
      'S057',
      'S058',
      'S059',
      'S060',
    ])
    expect(result.errors).toEqual([
      'prices confirmation for S051, S052, S053, S054, S055, S056, S057, S058, S059, S060: the CMS answered 500',
    ])
  })

  it('reconciles a partial bulk 400 response so 18 confirmed rows keep their checkedAt and only 1 failed row logs an error', async () => {
    const symbols = Array.from(
      { length: 19 },
      (_, index) => `S${String(index + 1).padStart(2, '0')}`,
    )
    const cms = fakeCms({
      confirmResult: (ids) => ({
        confirmedIds: ids.filter((id) => id !== 19),
        failed: new Map([[19, 'The following field is invalid: symbol']]),
      }),
    })
    const result = await store(
      cms,
      symbols.map((symbol) => quoted(symbol, 300, YESTERDAY)),
      symbols.map((symbol, index) =>
        known(symbol, 300, YESTERDAY, 'USD', AFTER_THE_CLOSE, index + 1),
      ),
    )

    expect(result.confirmed).toBe(18)
    expect(result.resolved).toBe(18)
    expect(result.fresh.size).toBe(18)
    expect(result.fresh.has('S19')).toBe(false)
    expect(result.prices.filter((price) => price.checkedAt === RUN_CLOCK)).toHaveLength(18)
    expect(result.prices.find((price) => price.symbol === 'S19')?.checkedAt).toBe(AFTER_THE_CLOSE)
    expect(result.logs).toEqual([
      {
        symbol: 'S19',
        source: 'yahoo',
        ok: false,
        message: 'confirmation rejected — The following field is invalid: symbol',
        at: RUN_CLOCK,
      },
    ])
    expect(result.errors).toEqual([
      'prices confirmation failed for S19: The following field is invalid: symbol',
    ])
  })
})
