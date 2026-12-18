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
      fetchedAt: NOW,
      checkedAt: NOW,
      ageHours: 0,
      stale: false,
    })
    expect(answer.baseCurrency).toBe('EUR')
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
      via: null,
      checkedAt: NOW,
    })
    expect(holdings.rows.find((row) => row.id === asml.id)).toMatchObject({
      fxRate: 1,
      fxBasis: { kind: 'none', via: null, checkedAt: null },
    })
  })
})
