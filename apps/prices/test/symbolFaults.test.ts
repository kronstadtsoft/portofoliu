import type { NetWorthPrice } from '@portfolio/shared'
import type { ChainOutcome, SourceAttempt } from '@portfolio/shared/quotes'
import { describe, expect, it } from 'vitest'
import { degradedReasons } from '../src/alertPolicy'
import type { PriceDoc, UserSettingsDoc } from '../src/cmsTypes'
import { storePrices } from '../src/stages'
import { runTenant, type SharedPrices, type TenantWork } from '../src/tenantRun'
import { fakeCms, holdingDoc, OWNER, SNAPSHOT_DATE, storedSnapshot } from './fakes/cms'
import { cleanRun } from './fixtures/runs'

const AT = new Date('2026-08-01T01:00:00.000Z')

const YESTERDAY = '2026-07-31T20:00:00.000Z'

const SETTINGS: UserSettingsDoc = {
  owner: OWNER,
  ownerEmail: null,
  baseCurrency: 'EUR',
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
}

const storedPrice = (symbol: string, price: number): NetWorthPrice => ({
  symbol,
  price,
  currency: 'EUR',
  fetchedAt: YESTERDAY,
  checkedAt: YESTERDAY,
  source: 'yahoo',
})

const workWith = (holdings: TenantWork['holdings']): TenantWork => ({
  settings: SETTINGS,
  holdings,
  research: [],
  alerts: [],
  heldSymbols: holdings.flatMap((holding) => (holding.symbol === null ? [] : [holding.symbol])),
  watchedSymbols: [],
  priceable: true,
  errors: [],
})

const sharedWith = (
  prices: readonly NetWorthPrice[],
  unresolved: readonly string[],
  neverResolved: readonly string[],
): SharedPrices => ({
  prices,
  fresh: new Map<string, NetWorthPrice>(),
  previous: new Map<string, PriceDoc>(),
  closes: new Map<string, PriceDoc>(),
  unresolved: new Set(unresolved),
  neverResolved: new Set(neverResolved),
  fxRates: new Map(),
  startedAt: AT,
  snapshotDate: SNAPSHOT_DATE,
})

const HELD = [
  holdingDoc({ id: 1, symbol: 'AAPL', quantity: 10 }),
  holdingDoc({ id: 2, symbol: 'NOTAREALTICKER123', quantity: 5 }),
]

describe('one bad symbol against the account snapshot', () => {
  it('writes the day even when the run is more degraded than the row already stored', async () => {
    const cms = fakeCms({
      snapshot: storedSnapshot({ valuedCount: 1, unvaluedCount: 0, totalValue: 1200 }),
    })
    const outcome = await runTenant(
      {} as Env,
      cms.client,
      workWith(HELD),
      sharedWith([storedPrice('AAPL', 100)], ['NOTAREALTICKER123'], ['NOTAREALTICKER123']),
    )

    expect(outcome.summary.snapshotAction).toBe('updated')
    expect(cms.patched).toHaveLength(1)
    expect(cms.patched.at(0)?.input.unvaluedCount).toBe(1)
  })

  it('values the hole from the stored price rather than dropping the whole account', async () => {
    const cms = fakeCms({
      snapshot: storedSnapshot({ valuedCount: 1, unvaluedCount: 0, totalValue: 1200 }),
    })
    const outcome = await runTenant(
      {} as Env,
      cms.client,
      workWith(HELD),
      sharedWith([storedPrice('AAPL', 100)], ['NOTAREALTICKER123'], ['NOTAREALTICKER123']),
    )

    expect(cms.patched.at(0)?.input.totalValue).toBe(1000)
    expect(outcome.summary.totalValue).toBe(1000)
    expect(outcome.summary.unvaluedCount).toBe(1)
  })
})

describe('never resolved against temporarily failing', () => {
  it('keeps a symbol that never had a stored price out of quotesFailed', async () => {
    const cms = fakeCms({ snapshot: storedSnapshot() })
    const outcome = await runTenant(
      {} as Env,
      cms.client,
      workWith(HELD),
      sharedWith([storedPrice('AAPL', 100)], ['NOTAREALTICKER123'], ['NOTAREALTICKER123']),
    )

    expect(outcome.summary.quotesFailed).toBe(0)
    expect(outcome.summary.symbolsNeverResolved).toBe(1)
  })

  it('leaves a symbol whose stored price failed today in quotesFailed', async () => {
    const cms = fakeCms({ snapshot: storedSnapshot() })
    const outcome = await runTenant(
      {} as Env,
      cms.client,
      workWith(HELD),
      sharedWith([storedPrice('AAPL', 100)], ['AAPL'], []),
    )

    expect(outcome.summary.quotesFailed).toBe(1)
    expect(outcome.summary.symbolsNeverResolved).toBe(0)
  })
})

describe('degradedReasons', () => {
  it('pages when a symbol with a stored price stops resolving', () => {
    expect(degradedReasons({ ...cleanRun, quotesFailed: 1 })).toHaveLength(1)
  })

  it('says nothing when the only fault is a symbol that never resolved', () => {
    expect(degradedReasons({ ...cleanRun, symbolsNeverResolved: 1 })).toEqual([])
  })
})

const failedAttempt = (source: SourceAttempt['source'], status: number): SourceAttempt => ({
  source,
  ok: false,
  message: `http: ${source} answered ${status}`,
  kind: 'http',
  status,
})

const unpriced = (symbol: string, attempts: readonly SourceAttempt[]): ChainOutcome => ({
  symbol,
  quote: null,
  source: null,
  attempts,
})

describe('the held symbols a run could not price', () => {
  it('names each one with every attempt of its chain, and leaves watch-only symbols out', async () => {
    const latest = new Map<string, PriceDoc>([
      [
        'VOD.L',
        {
          id: 7,
          symbol: 'VOD.L',
          price: 1.1785,
          currency: 'GBP',
          source: 'yahoo',
          fetchedAt: YESTERDAY,
          checkedAt: YESTERDAY,
        },
      ],
    ])
    const result = await storePrices(
      fakeCms().client,
      [
        unpriced('VOD.L', [failedAttempt('yahoo', 429), failedAttempt('cnbc', 503)]),
        unpriced('NOTAREALTICKER123', [failedAttempt('yahoo', 404)]),
        unpriced('ASML', [failedAttempt('yahoo', 404)]),
      ],
      latest,
      AT,
      new Set(['VOD.L', 'NOTAREALTICKER123']),
      new Map(),
    )

    expect(result.unpricedHeld).toEqual([
      {
        symbol: 'VOD.L',
        reason: 'yahoo: http: yahoo answered 429 | cnbc: http: cnbc answered 503',
        neverPriced: false,
      },
      {
        symbol: 'NOTAREALTICKER123',
        reason: 'yahoo: http: yahoo answered 404',
        neverPriced: true,
      },
    ])
  })
})
