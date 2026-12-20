import type { CurrencyCode } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { parseErApi, parseFrankfurter, toCurrencyList } from '../src/fx'
import { expectFailure, expectRates } from './expect'

const NOW = new Date('2026-08-01T01:00:00.000Z')

const WANTED: readonly CurrencyCode[] = ['USD', 'RON', 'GBP']

describe('parseFrankfurter', () => {
  it('stamps every rate with the ECB reference day at midnight UTC', () => {
    const payload = {
      amount: 1,
      base: 'EUR',
      date: '2026-07-31',
      rates: { CHF: 0.9304, GBP: 0.855_73, RON: 5.2467, USD: 1.1485 },
    }
    const rates = expectRates(parseFrankfurter('EUR', WANTED, payload))

    expect(rates).toEqual([
      {
        base: 'EUR',
        quote: 'USD',
        rate: 1.1485,
        at: '2026-07-31T00:00:00.000Z',
        source: 'frankfurter',
      },
      {
        base: 'EUR',
        quote: 'RON',
        rate: 5.2467,
        at: '2026-07-31T00:00:00.000Z',
        source: 'frankfurter',
      },
      {
        base: 'EUR',
        quote: 'GBP',
        rate: 0.855_73,
        at: '2026-07-31T00:00:00.000Z',
        source: 'frankfurter',
      },
    ])
  })

  it('never quotes the base against itself', () => {
    const payload = { base: 'EUR', date: '2026-07-31', rates: { EUR: 1, USD: 1.1485 } }
    const rates = expectRates(parseFrankfurter('EUR', ['EUR', 'USD'], payload))

    expect(rates.map((rate) => rate.quote)).toEqual(['USD'])
  })

  it('reports a response with none of the requested currencies', () => {
    const payload = { base: 'EUR', date: '2026-07-31', rates: { JPY: 170 } }

    expect(expectFailure(parseFrankfurter('EUR', WANTED, payload)).kind).toBe('no-rates')
  })

  it('reports a response with no date', () => {
    expect(expectFailure(parseFrankfurter('EUR', WANTED, { rates: { USD: 1.1 } })).kind).toBe(
      'parse',
    )
  })
})

describe('parseErApi', () => {
  it('normalizes the provider update time to UTC midnight and tags source as er-api', () => {
    const payload = {
      result: 'success',
      time_last_update_unix: 1_785_542_551,
      base_code: 'EUR',
      rates: { USD: 1.1486, RON: 5.2468, GBP: 0.8558 },
    }
    const rates = expectRates(parseErApi('EUR', WANTED, payload, NOW))

    expect(rates).toHaveLength(3)
    expect(rates[0]).toEqual({
      base: 'EUR',
      quote: 'USD',
      rate: 1.1486,
      at: '2026-08-01T00:00:00.000Z',
      source: 'er-api',
    })
  })

  it('falls back to UTC midnight of the run clock when the provider gives no update time', () => {
    const payload = { result: 'success', base_code: 'EUR', rates: { USD: 1.1486 } }
    const [rate] = expectRates(parseErApi('EUR', ['USD'], payload, NOW))

    expect(rate?.at).toBe('2026-08-01T00:00:00.000Z')
    expect(rate?.source).toBe('er-api')
  })

  it('refuses a response that did not report success', () => {
    const payload = { result: 'error', rates: { USD: 1.1 } }

    expect(expectFailure(parseErApi('EUR', WANTED, payload, NOW)).kind).toBe('parse')
  })
})

describe('toCurrencyList', () => {
  it('deduplicates, sorts and drops codes outside the vocabulary', () => {
    expect(toCurrencyList(['USD', 'usd', 'RON', 'ZAR', 'EUR'])).toEqual(['EUR', 'RON', 'USD'])
  })
})
