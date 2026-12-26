import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Answer, Call, FakeCms, Reply } from './fakes/cms'
import {
  amsterdamRows,
  apple,
  appleRow,
  asml,
  cash,
  fxRow,
  holdingsOf,
  ledger,
  NOW,
  requestsTo,
  ronRow,
  summaryOf,
  usdRow,
} from './fakes/ledger'
import { called, jsonOf, toolsAnswering } from './fakes/server'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

const A_WEEK_BACK = '2026-07-31T12:15:03.000Z'

const STALE_HOURS = 168

const CLOSE_HOURS = 16.3

const TIGHT_HOURS = 12

interface FxRow {
  readonly base: string
  readonly quote: string
  readonly rate: number
  readonly kind: 'direct' | 'inverse' | 'cross'
  readonly via?: string
  readonly fetchedAt: string
  readonly checkedAt: string
  readonly ageHours: number | null
  readonly stale: boolean
}

interface FxAnswer {
  readonly baseCurrency: string
  readonly staleAfterHours: number
  readonly inPlayOnly: boolean
  readonly rows: readonly FxRow[]
  readonly truncated: boolean
  readonly missingQuotes: readonly string[]
}

interface Asked {
  readonly cms: FakeCms
  readonly answer: FxAnswer
}

const gbpRow = fxRow(93, 'EUR', 'GBP', 0.85, NOW)

const staleRonRow = fxRow(94, 'EUR', 'RON', 5, A_WEEK_BACK)

const staleUsdRow = fxRow(95, 'EUR', 'USD', 1.153, A_WEEK_BACK)

const confirmedRonRow = { ...fxRow(96, 'EUR', 'RON', 5, A_WEEK_BACK), checkedAt: NOW }

const askingFx = async (ledgerAnswer: Answer, args?: Record<string, unknown>): Promise<Asked> => {
  const { cms, tools } = toolsAnswering(ledgerAnswer)

  return { cms, answer: jsonOf(await called(tools, 'list_fx_rates', args)) as FxAnswer }
}

const quotesOf = (answer: FxAnswer): readonly string[] => answer.rows.map((row) => row.quote)

const rowFor = (answer: FxAnswer, quote: string): FxRow | undefined =>
  answer.rows.find((row) => row.quote === quote)

const holdingUsdAndRon = {
  holdings: [apple, cash],
  prices: [{ ...appleRow, fetchedAt: NOW }],
}

const forgottenGbpRow = fxRow(97, 'EUR', 'GBP', 0.85, A_WEEK_BACK)

const manyUsdRows = Array.from({ length: 200 }, (_, index) => ({
  ...usdRow,
  id: 1000 + index,
  fetchedAt: new Date(Date.parse(NOW) - index * 60_000).toISOString(),
}))

const withThreshold =
  (base: Answer, fxStaleAfterHours: number): Answer =>
  (call: Call): Reply =>
    call.path === '/api/user-settings/mine'
      ? {
          body: {
            baseCurrency: 'EUR',
            priceStaleAfterMinutes: 120,
            fxStaleAfterHours,
            manualValueStaleAfterDays: 180,
          },
        }
      : base(call)

describe('list_fx_rates says which rates are in play', () => {
  it('asks only for the currencies something is priced in, not for the whole code list', async () => {
    const { cms, answer } = await askingFx(
      ledger({ ...holdingUsdAndRon, fxRates: [usdRow, ronRow, gbpRow] }),
    )

    expect(answer.inPlayOnly).toBe(true)
    expect(quotesOf(answer)).toEqual(['RON', 'USD'])
    expect(requestsTo(cms, MARKET_LATEST_PATH)).toHaveLength(1)
  })

  it('defaults to the rates in play, so an unheld currency needs asking for', async () => {
    const stored = ledger({ ...holdingUsdAndRon, fxRates: [usdRow, ronRow, gbpRow] })
    const { cms, answer } = await askingFx(stored, { inPlayOnly: false })

    expect(answer.inPlayOnly).toBe(false)
    expect(quotesOf(answer)).toEqual(['GBP', 'RON', 'USD'])
    expect(new Set(cms.calls.map((call) => call.path))).toEqual(
      new Set(['/api/user-settings/mine', MARKET_LATEST_PATH]),
    )
    expect(cms.calls).toHaveLength(2)
    expect(requestsTo(cms, MARKET_LATEST_PATH)[0]?.search.get('symbols')).toBe('')
  })

  it('lists a pair refreshed long ago beside one refreshed hundreds of times since', async () => {
    const { answer } = await askingFx(
      ledger({ ...holdingUsdAndRon, fxRates: [...manyUsdRows, forgottenGbpRow] }),
      { inPlayOnly: false },
    )

    expect(quotesOf(answer)).toEqual(['GBP', 'USD'])
    expect(rowFor(answer, 'USD')?.fetchedAt).toBe(NOW)
  })

  it('reports the pair as the account holds it, one row per currency', async () => {
    const { answer } = await askingFx(ledger({ ...holdingUsdAndRon, fxRates: [usdRow, ronRow] }))

    expect(rowFor(answer, 'USD')).toEqual({
      base: 'EUR',
      quote: 'USD',
      rate: 1.153,
      kind: 'direct',
      fetchedAt: NOW,
      checkedAt: NOW,
      ageHours: 0,
      stale: false,
    })
    expect(answer.baseCurrency).toBe('EUR')
    expect(answer.truncated).toBe(false)
  })
})

describe('inverse and triangulated cross rates match valuation parity', () => {
  const usdToEur = fxRow(98, 'USD', 'EUR', 0.867, NOW)
  const usdToRon = fxRow(99, 'USD', 'RON', 4.34, NOW)

  it('resolves inverse and cross rates in play without listing them in missingQuotes', async () => {
    const { answer } = await askingFx(
      ledger({ ...holdingUsdAndRon, fxRates: [usdToEur, usdToRon] }),
    )

    expect(answer.missingQuotes).toEqual([])
    expect(rowFor(answer, 'USD')).toEqual({
      base: 'EUR',
      quote: 'USD',
      rate: 1.1534,
      kind: 'inverse',
      fetchedAt: NOW,
      checkedAt: NOW,
      ageHours: 0,
      stale: false,
    })
    expect(rowFor(answer, 'RON')).toEqual({
      base: 'EUR',
      quote: 'RON',
      rate: 5.005_77,
      kind: 'cross',
      via: 'USD',
      fetchedAt: NOW,
      checkedAt: NOW,
      ageHours: 0,
      stale: false,
    })
  })

  it('uses the oldest leg checkedAt when assessing staleness of a cross rate', async () => {
    const staleUsdToEur = fxRow(100, 'USD', 'EUR', 0.867, A_WEEK_BACK)
    const { answer } = await askingFx(
      ledger({ ...holdingUsdAndRon, fxRates: [staleUsdToEur, usdToRon] }),
    )

    expect(rowFor(answer, 'RON')).toMatchObject({
      kind: 'cross',
      via: 'USD',
      checkedAt: A_WEEK_BACK,
      ageHours: STALE_HOURS,
      stale: true,
    })
  })

  it('carries exact oldest fetchedAt across all four triangulated leg orientations', async () => {
    const OLDER_FETCH = '2026-08-05T00:00:00.000Z'
    const NEWER_FETCH = '2026-08-06T00:00:00.000Z'
    const cases: readonly {
      readonly label: string
      readonly legs: readonly [ReturnType<typeof fxRow>, ReturnType<typeof fxRow>]
    }[] = [
      {
        label: 'EUR>USD + USD>RON (direct + direct)',
        legs: [
          { ...fxRow(201, 'EUR', 'USD', 1.25, OLDER_FETCH), checkedAt: NOW },
          { ...fxRow(202, 'USD', 'RON', 4.0, NEWER_FETCH), checkedAt: NOW },
        ],
      },
      {
        label: 'EUR>USD + RON>USD (direct + inverse)',
        legs: [
          { ...fxRow(203, 'EUR', 'USD', 1.25, NEWER_FETCH), checkedAt: NOW },
          { ...fxRow(204, 'RON', 'USD', 0.25, OLDER_FETCH), checkedAt: NOW },
        ],
      },
      {
        label: 'USD>EUR + USD>RON (inverse + direct)',
        legs: [
          { ...fxRow(205, 'USD', 'EUR', 0.8, OLDER_FETCH), checkedAt: NOW },
          { ...fxRow(206, 'USD', 'RON', 4.0, NEWER_FETCH), checkedAt: NOW },
        ],
      },
      {
        label: 'USD>EUR + RON>USD (inverse + inverse)',
        legs: [
          { ...fxRow(207, 'USD', 'EUR', 0.8, NEWER_FETCH), checkedAt: NOW },
          { ...fxRow(208, 'RON', 'USD', 0.25, OLDER_FETCH), checkedAt: NOW },
        ],
      },
    ]

    for (const { label, legs } of cases) {
      const { answer } = await askingFx(ledger({ ...holdingUsdAndRon, fxRates: legs }))

      expect(rowFor(answer, 'RON'), label).toEqual({
        base: 'EUR',
        quote: 'RON',
        rate: 5,
        kind: 'cross',
        via: 'USD',
        fetchedAt: OLDER_FETCH,
        checkedAt: NOW,
        ageHours: 0,
        stale: false,
      })
    }
  })

  it('includes resolvable inverse and cross pairs when inPlayOnly is false', async () => {
    const unrelatedPair = fxRow(101, 'GBP', 'JPY', 190, NOW)
    const { answer } = await askingFx(
      ledger({ ...holdingUsdAndRon, fxRates: [usdToEur, usdToRon, unrelatedPair] }),
      { inPlayOnly: false },
    )

    expect(quotesOf(answer)).toEqual(['RON', 'USD'])
    expect(rowFor(answer, 'USD')?.kind).toBe('inverse')
    expect(rowFor(answer, 'RON')).toMatchObject({ kind: 'cross', via: 'USD' })
    expect(answer.missingQuotes).toEqual([])
  })

  it('excludes delisted holdings so their quote currencies do not pollute quotesInPlay', async () => {
    const delistedGbp = {
      ...apple,
      id: 44,
      name: 'Delisted Corp',
      symbol: 'XLM.L',
      lifecycle: 'delisted',
    }
    const delistedPrice = {
      id: 501,
      symbol: 'XLM.L',
      price: 0.08,
      currency: 'GBP',
      source: 'yahoo',
      fetchedAt: A_WEEK_BACK,
      checkedAt: A_WEEK_BACK,
    }
    const { answer } = await askingFx(
      ledger({
        holdings: [apple, delistedGbp],
        prices: [{ ...appleRow, fetchedAt: NOW }, delistedPrice],
        fxRates: [usdRow],
      }),
    )

    expect(quotesOf(answer)).toEqual(['USD'])
    expect(answer.missingQuotes).toEqual([])
  })
})

describe('staleness is the account own threshold, measured from the last confirmation', () => {
  it('ages every row and flags the ones past fxStaleAfterHours', async () => {
    const { answer } = await askingFx(
      ledger({ ...holdingUsdAndRon, fxRates: [usdRow, staleRonRow] }),
    )

    expect(answer.staleAfterHours).toBe(36)
    expect(rowFor(answer, 'USD')).toMatchObject({ ageHours: 0, stale: false })
    expect(rowFor(answer, 'RON')).toMatchObject({ ageHours: STALE_HOURS, stale: true })
  })

  it('measures the age from checkedAt, so an old value date a refresh confirmed is not stale', async () => {
    const { answer } = await askingFx(
      ledger({ ...holdingUsdAndRon, fxRates: [usdRow, confirmedRonRow] }),
    )

    expect(rowFor(answer, 'RON')).toMatchObject({
      fetchedAt: A_WEEK_BACK,
      checkedAt: NOW,
      ageHours: 0,
      stale: false,
    })
  })

  it('reads the threshold from the account, and stales the same rate the summary does', async () => {
    const rates = { ...holdingUsdAndRon, fxRates: [usdRow, ronRow] }
    const tightened = withThreshold(ledger(rates), TIGHT_HOURS)
    const { answer } = await askingFx(tightened)
    const { answer: onTheDefault } = await askingFx(ledger(rates))
    const { summary } = await summaryOf(tightened)

    expect(answer.staleAfterHours).toBe(TIGHT_HOURS)
    expect(rowFor(answer, 'RON')).toMatchObject({ ageHours: CLOSE_HOURS, stale: true })
    expect(rowFor(onTheDefault, 'RON')).toMatchObject({ ageHours: CLOSE_HOURS, stale: false })
    expect(summary['issues']).toContain('stale-fx')
  })
})

describe('a rate never fetched is told apart from one fetched and gone stale', () => {
  it('names an in-play currency with no stored rate rather than leaving a silent gap', async () => {
    const { answer } = await askingFx(ledger({ ...holdingUsdAndRon, fxRates: [staleUsdRow] }))

    expect(quotesOf(answer)).toEqual(['USD'])
    expect(rowFor(answer, 'USD')?.stale).toBe(true)
    expect(answer.missingQuotes).toEqual(['RON'])
  })
})

describe('list_holdings says how each fxRate was arrived at', () => {
  it('marks the ordinary base-quoted rate inverted, and claims none where none was used', async () => {
    const holdings = await holdingsOf(
      ledger({
        holdings: [apple, asml],
        prices: [{ ...appleRow, fetchedAt: NOW }, ...amsterdamRows],
        fxRates: [usdRow],
      }),
    )

    expect(holdings.rows.find((row) => row.id === apple.id)?.fxBasis).toEqual({
      kind: 'inverse',
      checkedAt: NOW,
    })
    expect(holdings.rows.find((row) => row.id === asml.id)).toMatchObject({ fxRate: 1 })
    expect(holdings.rows.find((row) => row.id === asml.id)?.fxBasis).toBeUndefined()
  })
})
