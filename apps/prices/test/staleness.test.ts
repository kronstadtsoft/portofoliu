import { computeNetWorth, type NetWorthFxRate, type NetWorthPrice } from '@portfolio/shared'
import type { ChainOutcome } from '@portfolio/shared/quotes'
import { describe, expect, it } from 'vitest'
import type { FxRateDoc, PriceDoc } from '../src/cmsTypes'
import { fxConfirmWindows, priceConfirmWindows } from '../src/confirm'
import type { FxOutcome } from '../src/fx'
import { storeFxRates } from '../src/fxStage'
import { storePrices } from '../src/stages'
import { fakeCms, settingsDoc } from './fakes/cms'
import { fx, holding, input, price } from './fakes/networth'

const FRIDAY_CLOSE = '2026-07-31T20:00:00.000Z'

const ECB_FRIDAY = '2026-07-31T00:00:00.000Z'

const HELD: ReadonlySet<string> = new Set(['AAPL'])

const OWNER_PRICING_AAPL = {
  settings: settingsDoc(),
  heldSymbols: ['AAPL'],
  watchedSymbols: [],
}

const PRICE_WINDOWS = priceConfirmWindows([OWNER_PRICING_AAPL])

const FX_WINDOW = fxConfirmWindows([OWNER_PRICING_AAPL]).get('EUR') ?? 0

const appleRow = (checkedAt: string): PriceDoc => ({
  id: 42,
  symbol: 'AAPL',
  price: 300,
  currency: 'USD',
  source: 'yahoo',
  fetchedAt: FRIDAY_CLOSE,
  checkedAt,
})

const dollarRow = (checkedAt: string): FxRateDoc => ({
  id: 7,
  base: 'EUR',
  quote: 'USD',
  rate: 1.25,
  source: 'frankfurter',
  fetchedAt: ECB_FRIDAY,
  checkedAt,
})

const yahooAnswers = (at: string): ChainOutcome => ({
  symbol: 'AAPL',
  quote: { symbol: 'AAPL', price: 300, currency: 'USD', at },
  source: 'yahoo',
  attempts: [{ source: 'yahoo', ok: true, message: `300 USD at ${at}`, kind: null, status: null }],
})

const yahooFails: ChainOutcome = {
  symbol: 'AAPL',
  quote: null,
  source: null,
  attempts: [
    { source: 'yahoo', ok: false, message: 'http: yahoo answered 429', kind: 'http', status: 429 },
  ],
}

const frankfurterAnswers: FxOutcome = {
  source: 'frankfurter',
  rates: [{ base: 'EUR', quote: 'USD', rate: 1.25, at: ECB_FRIDAY, source: 'frankfurter' }],
  attempts: [{ source: 'frankfurter', ok: true, message: '1 of 1 rates' }],
}

const noProviderAnswers: FxOutcome = {
  source: null,
  rates: [],
  attempts: [{ source: 'frankfurter', ok: false, message: 'http: frankfurter answered 502' }],
}

const refreshPrices = (
  cms: ReturnType<typeof fakeCms>,
  outcome: ChainOutcome,
  stored: PriceDoc,
  at: string,
) =>
  storePrices(cms.client, [outcome], new Map([['AAPL', stored]]), new Date(at), HELD, PRICE_WINDOWS)

const refreshRates = (
  cms: ReturnType<typeof fakeCms>,
  outcome: FxOutcome,
  stored: FxRateDoc,
  at: string,
) => storeFxRates(cms.client, 'EUR', outcome, new Map([['USD', stored]]), new Date(at), FX_WINDOW)

const appleAt = (
  prices: readonly NetWorthPrice[],
  fxRates: readonly NetWorthFxRate[],
  asOf: string,
) =>
  computeNetWorth(
    input({
      holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 })],
      prices,
      fxRates,
      asOf: new Date(asOf),
    }),
  ).holdings[0]

describe('a price is stale only when no refresh has confirmed it within the threshold', () => {
  it('reads a closed market with an unchanged quote, confirmed ten minutes ago, as not stale', async () => {
    const stage = await refreshPrices(
      fakeCms(),
      yahooAnswers(FRIDAY_CLOSE),
      appleRow('2026-07-31T20:15:00.000Z'),
      '2026-08-01T12:00:00.000Z',
    )
    const apple = appleAt(
      stage.prices,
      [fx('USD', 1.25, ECB_FRIDAY, '2026-08-01T12:00:00.000Z')],
      '2026-08-01T12:10:00.000Z',
    )

    expect(apple).toMatchObject({
      value: 2400,
      pricedAt: '2026-07-31T20:00:00.000Z',
      priceCheckedAt: '2026-08-01T12:00:00.000Z',
      issues: [],
      stale: false,
    })
  })

  it('reads a last good check three hours ago, with failed checks since, as stale', async () => {
    const cms = fakeCms()
    const lastGood = appleRow('2026-08-01T09:00:00.000Z')

    await refreshPrices(cms, yahooFails, lastGood, '2026-08-01T10:30:00.000Z')

    const stage = await refreshPrices(cms, yahooFails, lastGood, '2026-08-01T12:00:00.000Z')
    const apple = appleAt(
      stage.prices,
      [fx('USD', 1.25, ECB_FRIDAY, '2026-08-01T12:00:00.000Z')],
      '2026-08-01T12:00:00.000Z',
    )

    expect(cms.confirmed).toEqual([])
    expect(apple).toMatchObject({
      value: 2400,
      pricedAt: '2026-07-31T20:00:00.000Z',
      priceCheckedAt: '2026-08-01T09:00:00.000Z',
      issues: ['stale-price'],
      stale: true,
    })
  })
})

describe('an exchange rate is stale only when no refresh has confirmed it within the threshold', () => {
  it('reads a rate unchanged over the weekend, but confirmed on Sunday, as not stale', async () => {
    const stage = await refreshRates(
      fakeCms(),
      frankfurterAnswers,
      dollarRow('2026-07-31T16:15:00.000Z'),
      '2026-08-02T12:00:00.000Z',
    )
    const apple = appleAt(
      [price('AAPL', 300, 'USD', FRIDAY_CLOSE, '2026-08-02T12:00:00.000Z')],
      stage.rates,
      '2026-08-02T12:10:00.000Z',
    )

    expect(apple).toMatchObject({
      value: 2400,
      fxBasis: { kind: 'inverse', via: null, checkedAt: '2026-08-02T12:00:00.000Z' },
      issues: [],
      stale: false,
    })
  })

  it('reads a rate no provider has confirmed since Friday as stale on Sunday', async () => {
    const cms = fakeCms()
    const stage = await refreshRates(
      cms,
      noProviderAnswers,
      dollarRow('2026-07-31T16:15:00.000Z'),
      '2026-08-02T12:00:00.000Z',
    )
    const apple = appleAt(
      [price('AAPL', 300, 'USD', FRIDAY_CLOSE, '2026-08-02T12:00:00.000Z')],
      stage.rates,
      '2026-08-02T12:10:00.000Z',
    )

    expect(cms.confirmed).toEqual([])
    expect(apple).toMatchObject({
      value: 2400,
      fxBasis: { kind: 'inverse', via: null, checkedAt: '2026-07-31T16:15:00.000Z' },
      issues: ['stale-fx'],
      stale: true,
    })
  })
})
