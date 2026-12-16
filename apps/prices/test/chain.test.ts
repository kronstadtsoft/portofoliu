import type { PriceSource } from '@portfolio/shared'
import {
  DEFAULT_SOURCE_CHAIN,
  describeAttempts,
  type QuoteResult,
  type QuoteSource,
  quoteFailed,
  quoteOk,
  resolveQuote,
  sourcesFor,
} from '@portfolio/shared/quotes'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CNBC_QUOTE_FIXTURES } from './fixtures/cnbc'

const AT = '2026-07-31T20:00:01.000Z'

const stubSource = (
  id: PriceSource,
  supports: (symbol: string) => boolean,
  result: (symbol: string) => QuoteResult,
  calls: string[],
): QuoteSource => ({
  id,
  supports,
  fetchQuote: (symbol) => {
    calls.push(id)

    return Promise.resolve(result(symbol))
  },
})

const always = (): boolean => true

describe('sourcesFor', () => {
  it('offers yahoo then gold-api for the gold future and never cnbc', () => {
    expect(sourcesFor('GC=F', DEFAULT_SOURCE_CHAIN).map((source) => source.id)).toEqual([
      'yahoo',
      'gold-api',
    ])
  })

  it('offers yahoo then the BVB scrape for a Bucharest listing', () => {
    expect(sourcesFor('TLV.RO', DEFAULT_SOURCE_CHAIN).map((source) => source.id)).toEqual([
      'yahoo',
      'scrape',
    ])
  })

  it('offers yahoo then cnbc for a US or London equity', () => {
    expect(sourcesFor('AAPL', DEFAULT_SOURCE_CHAIN).map((source) => source.id)).toEqual([
      'yahoo',
      'cnbc',
    ])
    expect(sourcesFor('VOD.L', DEFAULT_SOURCE_CHAIN).map((source) => source.id)).toEqual([
      'yahoo',
      'cnbc',
    ])
  })
})

describe('resolveQuote', () => {
  it('stops at the first source that answers', async () => {
    const calls: string[] = []
    const chain = [
      stubSource(
        'yahoo',
        always,
        (symbol) => quoteOk({ symbol, price: 10, currency: 'USD', at: AT }),
        calls,
      ),
      stubSource('cnbc', always, () => quoteFailed('http', 'never reached'), calls),
    ]
    const outcome = await resolveQuote('AAPL', chain)

    expect(calls).toEqual(['yahoo'])
    expect(outcome.source).toBe('yahoo')
    expect(outcome.quote?.price).toBe(10)
    expect(outcome.attempts).toHaveLength(1)
  })

  it('falls through to the next source and records the failed attempt', async () => {
    const calls: string[] = []
    const chain = [
      stubSource('yahoo', always, () => quoteFailed('http', 'yahoo answered 429'), calls),
      stubSource(
        'cnbc',
        always,
        (symbol) => quoteOk({ symbol, price: 11, currency: 'USD', at: AT }),
        calls,
      ),
    ]
    const outcome = await resolveQuote('AAPL', chain)

    expect(calls).toEqual(['yahoo', 'cnbc'])
    expect(outcome.source).toBe('cnbc')
    expect(describeAttempts(outcome.attempts)).toContain('yahoo: http: yahoo answered 429')
  })

  it('gives up with every attempt recorded when no source answers', async () => {
    const calls: string[] = []
    const chain = [
      stubSource('yahoo', always, () => quoteFailed('http', 'yahoo answered 429'), calls),
      stubSource('cnbc', always, () => quoteFailed('http', 'cnbc answered 503'), calls),
    ]
    const outcome = await resolveQuote('AAPL', chain)

    expect(calls).toEqual(['yahoo', 'cnbc'])
    expect(outcome.quote).toBeNull()
    expect(outcome.source).toBeNull()
    expect(outcome.attempts.map((attempt) => attempt.ok)).toEqual([false, false])
  })

  it('skips sources that do not claim the symbol', async () => {
    const calls: string[] = []
    const chain = [
      stubSource(
        'gold-api',
        (symbol) => symbol === 'XAU',
        () => quoteFailed('http', 'x'),
        calls,
      ),
      stubSource(
        'yahoo',
        always,
        (symbol) => quoteOk({ symbol, price: 12, currency: 'USD', at: AT }),
        calls,
      ),
    ]
    const outcome = await resolveQuote('AAPL', chain)

    expect(calls).toEqual(['yahoo'])
    expect(outcome.source).toBe('yahoo')
  })

  it('reports that nothing claims the symbol at all', async () => {
    const outcome = await resolveQuote('AAPL', [])

    expect(outcome.quote).toBeNull()
    expect(outcome.attempts[0]?.message).toContain('no source claims')
  })
})

const neverAnswers = (signal: AbortSignal | null | undefined): Promise<Response> =>
  new Promise((_, reject) => {
    signal?.addEventListener('abort', () => {
      reject(signal.reason)
    })
  })

describe('a source that never answers', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('times out within the quote timeout and lets the next source answer', async () => {
    vi.stubGlobal('fetch', (input: unknown, init?: RequestInit) =>
      String(input).startsWith('https://query1.finance.yahoo.com/')
        ? neverAnswers(init?.signal)
        : Promise.resolve(Response.json(CNBC_QUOTE_FIXTURES.aapl)),
    )
    const started = Date.now()
    const outcome = await resolveQuote('AAPL')
    const elapsed = Date.now() - started

    expect(outcome.source).toBe('cnbc')
    expect(outcome.quote?.price).toBe(343.46)
    expect(outcome.attempts[0]).toEqual({
      source: 'yahoo',
      ok: false,
      message: 'network: yahoo did not answer within 4000 ms',
      kind: 'network',
      status: null,
    })
    expect(elapsed).toBeGreaterThanOrEqual(4000)
    expect(elapsed).toBeLessThan(5000)
  }, 15_000)
})
