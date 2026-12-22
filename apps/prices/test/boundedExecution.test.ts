import type { CurrencyCode } from '@portfolio/shared'
import type { ChainOutcome, QuoteFailureKind } from '@portfolio/shared/quotes'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CmsClient } from '../src/cms'
import { settleSharedFx, storeFxRates } from '../src/fxStage'
import { QUOTE_CONCURRENCY, resolveWithRetry, settleQuotes } from '../src/lookup'
import { CMS_WRITE_CONCURRENCY } from '../src/pool'
import { storePrices, writeFetchLog } from '../src/stages'
import { fakeCms } from './fakes/cms'
import { quoted, TODAY } from './fixtures/stage'

const AT = new Date('2026-08-01T01:00:00.000Z')

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const failureOutcome = (
  symbol: string,
  kind: QuoteFailureKind,
  status: number | null = null,
): ChainOutcome => ({
  symbol,
  quote: null,
  source: null,
  attempts: [{ source: 'scrape', ok: false, message: `${kind} ${status ?? ''}`, kind, status }],
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('bounded CMS write concurrency', () => {
  it('caps in-flight createPrice calls in storePrices at CMS_WRITE_CONCURRENCY (4)', async () => {
    const base = fakeCms()
    let inFlight = 0
    let peak = 0
    const cms: CmsClient = {
      ...base.client,
      createPrice: async (input) => {
        inFlight += 1
        peak = Math.max(peak, inFlight)
        await delay(10)
        inFlight -= 1

        return base.client.createPrice(input)
      },
    }
    const outcomes = Array.from({ length: 12 }, (_, index) =>
      quoted(`SYM${index}`, 100 + index, TODAY),
    )

    const result = await storePrices(cms, outcomes, new Map(), AT, new Set(), new Map())

    expect(result.written).toBe(12)
    expect(peak).toBeLessThanOrEqual(CMS_WRITE_CONCURRENCY)
    expect(peak).toBeGreaterThan(1)
  })

  it('caps in-flight logFetch calls in writeFetchLog at CMS_WRITE_CONCURRENCY (4)', async () => {
    const base = fakeCms()
    let inFlight = 0
    let peak = 0
    const cms: CmsClient = {
      ...base.client,
      logFetch: async (entry) => {
        inFlight += 1
        peak = Math.max(peak, inFlight)
        await delay(10)
        inFlight -= 1

        return base.client.logFetch(entry)
      },
    }
    const entries = Array.from({ length: 12 }, (_, index) => ({
      symbol: `SYM${index}`,
      source: 'yahoo',
      ok: true,
      message: 'ok',
      at: TODAY,
    }))
    const errors: string[] = []

    await writeFetchLog(cms, entries, errors)

    expect(errors).toEqual([])
    expect(base.logs).toHaveLength(12)
    expect(peak).toBeLessThanOrEqual(CMS_WRITE_CONCURRENCY)
    expect(peak).toBeGreaterThan(1)
  })

  it('caps in-flight createFxRate calls in storeFxRates and settleSharedFx at CMS_WRITE_CONCURRENCY (4)', async () => {
    const base = fakeCms()
    let writeInFlight = 0
    let writePeak = 0
    const cms: CmsClient = {
      ...base.client,
      createFxRate: async (input) => {
        writeInFlight += 1
        writePeak = Math.max(writePeak, writeInFlight)
        await delay(10)
        writeInFlight -= 1

        return base.client.createFxRate(input)
      },
    }
    const quotes: readonly CurrencyCode[] = ['USD', 'GBP', 'RON', 'CHF', 'JPY', 'CAD', 'AUD', 'SEK']
    const directStage = await storeFxRates(
      cms,
      'EUR',
      {
        source: 'frankfurter',
        attempts: [{ source: 'frankfurter', ok: true, message: 'ok' }],
        rates: quotes.map((quote, index) => ({
          base: 'EUR',
          quote,
          rate: 1 + index * 0.1,
          at: '2026-08-01T00:00:00.000Z',
          source: 'frankfurter',
        })),
      },
      new Map(),
      AT,
      0,
    )

    expect(directStage.written).toBe(quotes.length)
    expect(writePeak).toBeLessThanOrEqual(CMS_WRITE_CONCURRENCY)
    expect(writePeak).toBeGreaterThan(1)

    // Verify settleSharedFx across 5 bases x 4 quotes never exceeds CMS_WRITE_CONCURRENCY either.
    writePeak = 0
    let fxFetchInFlight = 0
    let fxFetchPeak = 0

    vi.stubGlobal('fetch', async (input: unknown) => {
      const url = new URL(String(input))

      fxFetchInFlight += 1
      fxFetchPeak = Math.max(fxFetchPeak, fxFetchInFlight)
      await delay(10)
      fxFetchInFlight -= 1

      const wanted = (url.searchParams.get('symbols') ?? '').split(',')
      const rates = Object.fromEntries(wanted.map((code, index) => [code, 1.1 + index * 0.05]))

      return Response.json({
        amount: 1,
        base: url.searchParams.get('base'),
        date: '2026-08-01',
        rates,
      })
    })

    const wantedByBase = new Map<CurrencyCode, readonly CurrencyCode[]>([
      ['EUR', ['USD', 'GBP', 'RON', 'CHF']],
      ['USD', ['EUR', 'GBP', 'RON', 'CHF']],
      ['GBP', ['EUR', 'USD', 'RON', 'CHF']],
      ['RON', ['EUR', 'USD', 'GBP', 'CHF']],
      ['CHF', ['EUR', 'USD', 'GBP', 'RON']],
    ])
    const shared = await settleSharedFx(
      cms,
      wantedByBase,
      [],
      new AbortController().signal,
      AT,
      new Map(),
    )

    expect(shared.written).toBe(20)
    expect(fxFetchPeak).toBeLessThanOrEqual(CMS_WRITE_CONCURRENCY)
    expect(writePeak).toBeLessThanOrEqual(CMS_WRITE_CONCURRENCY)
  })
})

describe('quote concurrency, abort propagation, and transient retry', () => {
  it('uses QUOTE_CONCURRENCY = 5 and propagates deadline AbortSignal to the resolver', async () => {
    expect(QUOTE_CONCURRENCY).toBe(5)

    const controller = new AbortController()
    const seenSignals: (AbortSignal | undefined)[] = []

    await settleQuotes(['AAPL', 'MSFT'], undefined, {
      staggerMs: 0,
      retryDelayMs: 0,
      deadline: controller.signal,
      resolve: (symbol, signal) => {
        seenSignals.push(signal)

        return Promise.resolve(quoted(symbol, 100, TODAY))
      },
    })

    expect(seenSignals).toEqual([controller.signal, controller.signal])
  })

  it.each([
    { label: 'HTTP 520', kind: 'http' as const, status: 520 },
    { label: 'HTTP 521', kind: 'http' as const, status: 521 },
    { label: 'HTTP 525', kind: 'http' as const, status: 525 },
    { label: 'HTTP 429', kind: 'http' as const, status: 429 },
    { label: 'network error', kind: 'network' as const, status: null },
  ])(
    'retries once on transient $label and succeeds on the second attempt',
    async ({ kind, status }) => {
      let calls = 0
      const outcome = await resolveWithRetry(
        'TLV.RO',
        (symbol) => {
          calls += 1

          return Promise.resolve(
            calls === 1
              ? failureOutcome(symbol, kind, status)
              : quoted(symbol, 28.5, TODAY, 'RON', 'scrape'),
          )
        },
        { retryDelayMs: 0 },
      )

      expect(calls).toBe(2)
      expect(outcome.quote?.price).toBe(28.5)
    },
  )

  it('caps transient retries at one retry even when the second attempt also fails', async () => {
    let calls = 0
    const outcome = await resolveWithRetry(
      'TLV.RO',
      (symbol) => {
        calls += 1

        return Promise.resolve(failureOutcome(symbol, 'http', 525))
      },
      { retryDelayMs: 0 },
    )

    expect(calls).toBe(2)
    expect(outcome.quote).toBeNull()
  })

  it.each([
    { label: 'HTTP 404', kind: 'http' as const, status: 404 },
    { label: 'HTTP 400', kind: 'http' as const, status: 400 },
    { label: 'no-price', kind: 'no-price' as const, status: null },
    { label: 'parse', kind: 'parse' as const, status: null },
    { label: 'unknown-currency', kind: 'unknown-currency' as const, status: null },
    { label: 'unsupported', kind: 'unsupported' as const, status: null },
  ])('does not retry definitive $label failures', async ({ kind, status }) => {
    let calls = 0
    const outcome = await resolveWithRetry(
      'BAD.RO',
      (symbol) => {
        calls += 1

        return Promise.resolve(failureOutcome(symbol, kind, status))
      },
      { retryDelayMs: 0 },
    )

    expect(calls).toBe(1)
    expect(outcome.quote).toBeNull()
  })

  it('skips retry immediately when the deadline signal is aborted', async () => {
    const controller = new AbortController()
    let calls = 0
    const outcome = await resolveWithRetry(
      'TLV.RO',
      (symbol) => {
        calls += 1
        controller.abort()

        return Promise.resolve(failureOutcome(symbol, 'http', 520))
      },
      { deadline: controller.signal, retryDelayMs: 500 },
    )

    expect(calls).toBe(1)
    expect(outcome.quote).toBeNull()
  })

  it('preserves first-pass diagnostics on retry failure while keeping retry success clean for admission', async () => {
    let failCalls = 0
    const failedBoth = await resolveWithRetry(
      'TLV.RO',
      (symbol) => {
        failCalls += 1

        return Promise.resolve(
          failCalls === 1
            ? failureOutcome(symbol, 'http', 520)
            : failureOutcome(symbol, 'http', 525),
        )
      },
      { retryDelayMs: 0 },
    )

    expect(failedBoth.quote).toBeNull()
    expect(failedBoth.attempts.map((attempt) => attempt.status)).toEqual([520, 525])

    let okCalls = 0
    const succeededRetry = await resolveWithRetry(
      'AAPL',
      (symbol) => {
        okCalls += 1

        return Promise.resolve(
          okCalls === 1
            ? failureOutcome(symbol, 'http', 429)
            : quoted(symbol, 210, TODAY, 'USD', 'yahoo'),
        )
      },
      { retryDelayMs: 0 },
    )

    expect(succeededRetry.quote?.price).toBe(210)
    // Only the winning pass's single attempt is kept so admission does not treat primary retry as fallback.
    expect(succeededRetry.attempts).toHaveLength(1)
  })

  it('invokes onBatch for completed symbols and records all attempted symbols via onAttemptStart when one symbol hits deadline', async () => {
    const controller = new AbortController()
    const attempted: string[] = []
    const flushed: string[] = []

    await settleQuotes(
      ['FAST1', 'FAST2', 'SLOW1'],
      (outcomes) => {
        flushed.push(...outcomes.map((outcome) => outcome.symbol))
      },
      {
        concurrency: 3,
        batchSize: 3,
        staggerMs: 0,
        retryDelayMs: 0,
        deadline: controller.signal,
        onAttemptStart: (symbol) => {
          attempted.push(symbol)
        },
        resolve: async (symbol, signal) => {
          if (symbol === 'SLOW1') {
            await new Promise<void>((resolve) => {
              signal?.addEventListener('abort', () => resolve(), { once: true })
              setTimeout(() => {
                controller.abort()
              }, 20)
            })

            return failureOutcome(symbol, 'network')
          }

          return quoted(symbol, 100, TODAY)
        },
      },
    )

    expect(attempted).toEqual(['FAST1', 'FAST2', 'SLOW1'])
    expect(flushed).toEqual(['FAST1', 'FAST2'])
  })
})
