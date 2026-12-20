import type { CurrencyCode, FxSource } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import type { FxRateDoc } from '../src/cmsTypes'
import { fxConfirmWindows } from '../src/confirm'
import type { FxAttempt, FxOutcome, FxQuote } from '../src/fx'
import { storeFxRates } from '../src/fxStage'
import { fakeCms, settingsDoc } from './fakes/cms'

const AT = new Date('2026-08-01T01:00:00.000Z')

const RUN_CLOCK = '2026-08-01T01:00:00.000Z'

const THIRTEEN_HOURS_AGO = '2026-07-31T12:00:00.000Z'

const VALUE_DATE = '2026-07-31T00:00:00.000Z'

const DAY_BEFORE = '2026-07-30T00:00:00.000Z'

const DOLLAR: readonly FxQuote[] = [
  { base: 'EUR', quote: 'USD', rate: 1.1485, at: VALUE_DATE, source: 'frankfurter' },
]

const fxOutcomeOf = (
  rates: readonly FxQuote[],
  source: FxSource | null,
  attempts: readonly FxAttempt[] = [],
): FxOutcome => ({ source, rates, attempts })

const storedRate = (quote: CurrencyCode, checkedAt: string): FxRateDoc => ({
  id: 7,
  base: 'EUR',
  quote,
  rate: 1.1485,
  source: 'frankfurter',
  fetchedAt: VALUE_DATE,
  checkedAt,
})

const windowFor = (fxStaleAfterHours: number): number =>
  fxConfirmWindows([
    { settings: settingsDoc({ fxStaleAfterHours }), heldSymbols: [], watchedSymbols: [] },
  ]).get('EUR') ?? 0

const store = (
  cms: ReturnType<typeof fakeCms>,
  outcome: FxOutcome,
  stored: readonly FxRateDoc[] = [],
) =>
  storeFxRates(
    cms.client,
    'EUR',
    outcome,
    new Map(stored.map((doc) => [doc.quote, doc])),
    AT,
    windowFor(36),
  )

describe('storeFxRates', () => {
  it('stamps a new value date with the run clock', async () => {
    const cms = fakeCms()
    const result = await store(cms, fxOutcomeOf(DOLLAR, 'frankfurter'))

    expect(cms.fxRates).toEqual([
      {
        base: 'EUR',
        quote: 'USD',
        rate: 1.1485,
        source: 'frankfurter',
        fetchedAt: VALUE_DATE,
        checkedAt: RUN_CLOCK,
      },
    ])
    expect(result.rates[0]?.checkedAt).toBe(RUN_CLOCK)
    expect(result.written).toBe(1)
    expect(result.confirmed).toBe(0)
  })

  it('confirms a stored rate whose value date is unchanged once its last check is old', async () => {
    const cms = fakeCms()
    const result = await store(cms, fxOutcomeOf(DOLLAR, 'frankfurter'), [
      storedRate('USD', THIRTEEN_HOURS_AGO),
    ])

    expect(cms.fxRates).toHaveLength(0)
    expect(cms.confirmed).toEqual([{ collection: 'fx-rates', ids: [7], checkedAt: RUN_CLOCK }])
    expect(result.rates).toEqual([
      { base: 'EUR', quote: 'USD', rate: 1.1485, fetchedAt: VALUE_DATE, checkedAt: RUN_CLOCK },
    ])
    expect(result.written).toBe(0)
    expect(result.confirmed).toBe(1)
  })

  it('leaves a rate confirmed two hours ago alone under a 36-hour threshold', async () => {
    const cms = fakeCms()
    const result = await store(cms, fxOutcomeOf(DOLLAR, 'frankfurter'), [
      storedRate('USD', '2026-07-31T23:00:00.000Z'),
    ])

    expect(cms.confirmed).toEqual([])
    expect(result.confirmed).toBe(0)
    expect(result.rates[0]?.checkedAt).toBe('2026-07-31T23:00:00.000Z')
  })

  it('confirms a stored rate when an older value date is within half a percent of it', async () => {
    const cms = fakeCms()
    const older: FxQuote = {
      base: 'EUR',
      quote: 'USD',
      rate: 1.146,
      at: DAY_BEFORE,
      source: 'er-api',
    }
    const result = await store(cms, fxOutcomeOf([older], 'er-api'), [
      storedRate('USD', THIRTEEN_HOURS_AGO),
    ])

    expect(cms.fxRates).toHaveLength(0)
    expect(cms.confirmed).toEqual([{ collection: 'fx-rates', ids: [7], checkedAt: RUN_CLOCK }])
    expect(result.rates[0]?.rate).toBe(1.1485)
    expect(result.logs).toEqual([])
  })

  it('confirms nothing and logs both rates when an older value date is 70% away', async () => {
    const cms = fakeCms()
    const older: FxQuote = {
      base: 'EUR',
      quote: 'USD',
      rate: 1.9525,
      at: DAY_BEFORE,
      source: 'er-api',
    }
    const result = await store(cms, fxOutcomeOf([older], 'er-api'), [
      storedRate('USD', THIRTEEN_HOURS_AGO),
    ])

    expect(cms.confirmed).toEqual([])
    expect(result.confirmed).toBe(0)
    expect(result.rates[0]?.checkedAt).toBe(THIRTEEN_HOURS_AGO)
    expect(result.errors).toEqual([])
    expect(result.logs).toEqual([
      {
        symbol: 'FX EUR/USD',
        source: 'er-api',
        ok: false,
        message:
          'not confirmed — er-api answered 1.9525 USD at 2026-07-30T00:00:00.000Z, stored 1.1485 USD at 2026-07-31T00:00:00.000Z',
        at: RUN_CLOCK,
      },
    ])
  })

  it('writes nothing for a rate that another account confirmed earlier in this run', async () => {
    const cms = fakeCms()
    const result = await store(cms, fxOutcomeOf(DOLLAR, 'frankfurter'), [
      storedRate('USD', RUN_CLOCK),
    ])

    expect(cms.confirmed).toEqual([])
    expect(result.rates[0]?.checkedAt).toBe(RUN_CLOCK)
  })

  it('leaves a rate unconfirmed when no provider answered', async () => {
    const cms = fakeCms()
    const outcome = fxOutcomeOf([], null, [
      { source: 'frankfurter', ok: false, message: 'http: frankfurter answered 502' },
    ])
    const result = await store(cms, outcome, [storedRate('USD', THIRTEEN_HOURS_AGO)])

    expect(cms.confirmed).toEqual([])
    expect(result.rates[0]?.checkedAt).toBe(THIRTEEN_HOURS_AGO)
  })

  it('keeps the earlier confirmation and says why when the confirmation write fails', async () => {
    const cms = fakeCms({ failConfirm: true })
    const result = await store(cms, fxOutcomeOf(DOLLAR, 'frankfurter'), [
      storedRate('USD', THIRTEEN_HOURS_AGO),
    ])

    expect(result.rates[0]?.checkedAt).toBe(THIRTEEN_HOURS_AGO)
    expect(result.errors).toEqual(['fx-rates confirmation for FX EUR/USD: the CMS answered 500'])
    expect(result.logs).toEqual([
      {
        symbol: 'FX EUR/USD',
        source: 'frankfurter',
        ok: false,
        message: 'confirmation rejected — the CMS answered 500',
        at: RUN_CLOCK,
      },
    ])
  })

  it('names the provider that answered last when no provider answered at all', async () => {
    const cms = fakeCms()
    const outcome = fxOutcomeOf([], null, [
      { source: 'frankfurter', ok: false, message: 'http: frankfurter answered 502' },
      { source: 'er-api', ok: false, message: 'http: er-api answered 429' },
    ])
    const result = await store(cms, outcome)

    expect(result.logs).toHaveLength(1)
    expect(result.logs[0]?.symbol).toBe('FX EUR')
    expect(result.logs[0]?.source).toBe('er-api')
    expect(result.logs[0]?.message).toContain('er-api: http: er-api answered 429')
  })

  it('logs nothing when no currency needed a rate in the first place', async () => {
    const cms = fakeCms()
    const result = await store(cms, fxOutcomeOf([], null))

    expect(result.logs).toEqual([])
  })
})
