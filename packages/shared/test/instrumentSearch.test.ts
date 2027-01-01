import { afterEach, describe, expect, it, vi } from 'vitest'
import { findInstruments, readSearch } from '../src/quotes/search'

const answering = (body: unknown, status = 200) => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(body), { status })))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('findInstruments', () => {
  it('returns the listings the price feed can read, best match first', async () => {
    answering({
      quotes: [
        {
          symbol: 'VWCE.DE',
          shortname: 'VANGUARD FTSE ALL-WORLD U.ETF R',
          longname: 'Vanguard FTSE All-World UCITS ETF USD Acc',
          quoteType: 'ETF',
          exchange: 'GER',
          exchDisp: 'XETRA',
        },
        { symbol: '^VIX', shortname: 'Volatility Index', quoteType: 'INDEX', exchange: 'WCB' },
        { symbol: 'TLV.RO', shortname: 'Banca Transilvania', quoteType: 'EQUITY', exchange: 'BUH' },
        { symbol: '0P0000 X/1', shortname: 'Unreadable', quoteType: 'MUTUALFUND' },
        { index: 'crunchbase', name: 'A startup', isYahooFinance: false },
      ],
    })

    expect(await findInstruments('vanguard')).toEqual({
      ok: true,
      matches: [
        {
          symbol: 'VWCE.DE',
          name: 'Vanguard FTSE All-World UCITS ETF USD Acc',
          kind: 'etf',
          exchange: 'XETRA',
        },
        { symbol: 'TLV.RO', name: 'Banca Transilvania', kind: 'stock', exchange: 'BUH' },
      ],
    })
  })

  it('says why it has no listings, apart from an empty answer', async () => {
    answering({ quotes: [] })
    expect(await findInstruments('apple')).toEqual({ ok: true, matches: [] })

    answering({ finance: { error: 'moved' } })
    expect(await findInstruments('apple')).toMatchObject({ ok: false })

    answering({}, 429)
    expect(await findInstruments('apple')).toEqual({
      ok: false,
      message: 'Yahoo search answered 429',
    })
  })
})

describe('readSearch', () => {
  it('joins an ISIN however it is printed, and refuses a wrong check digit', () => {
    for (const isin of ['US0378331005', 'IE00B4L5Y983', 'ROTLVAACNOR1']) {
      expect(readSearch(isin), isin).toEqual({ query: isin })
    }

    expect(readSearch(' ie00 b4l5 y983 ')).toEqual({ query: 'IE00B4L5Y983' })
    expect(readSearch('US-037833100-5')).toEqual({ query: 'US0378331005' })
    expect(readSearch('IE00B4L5Y984')).toEqual({ refusal: 'bad-isin' })
  })

  it('leaves a name as typed, one of twelve characters that ends in a digit too', () => {
    for (const name of ['Vanguard 2040', 'Vanguard 2050', 'Fidelity 2030', 'BRK-B']) {
      expect(readSearch(name), name).toEqual({ query: name })
    }
  })

  it('refuses a search that is too short or too long', () => {
    expect(readSearch(' a ')).toEqual({ refusal: 'too-short' })
    expect(readSearch('a'.repeat(61))).toEqual({ refusal: 'too-long' })
  })
})
