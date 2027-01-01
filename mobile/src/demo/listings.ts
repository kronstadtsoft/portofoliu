import { matchesSearch } from '@portfolio/shared'
import type { InstrumentMatch } from '@portfolio/shared/instruments'

/** A few listings to find in the sample, which never asks the internet. The ISINs are real. */
const LISTINGS: readonly (InstrumentMatch & { readonly isin: string })[] = [
  { symbol: 'AAPL', name: 'Apple Inc.', kind: 'stock', exchange: 'NASDAQ', isin: 'US0378331005' },
  {
    symbol: 'TLV.RO',
    name: 'Banca Transilvania S.A.',
    kind: 'stock',
    exchange: 'Bucharest',
    isin: 'ROTLVAACNOR1',
  },
  {
    symbol: 'SXR8.DE',
    name: 'iShares Core S&P 500 UCITS ETF',
    kind: 'etf',
    exchange: 'XETRA',
    isin: 'IE00B5BMR087',
  },
  {
    symbol: 'CSPX.L',
    name: 'iShares Core S&P 500 UCITS ETF',
    kind: 'etf',
    exchange: 'London',
    isin: 'IE00B5BMR087',
  },
]

export const demoListings = (typed: string): readonly InstrumentMatch[] =>
  typed.trim() === ''
    ? []
    : LISTINGS.filter(({ symbol, name, isin }) =>
        matchesSearch(typed, `${name} ${symbol} ${isin}`),
      ).map(({ isin: _isin, ...listing }) => listing)
