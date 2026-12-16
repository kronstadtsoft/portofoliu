const cnbcBody = (quote: Record<string, string>) => ({
  ExtendedQuoteResult: { ExtendedQuote: { QuickQuote: [quote] } },
})

const CNBC_QUOTE_FIXTURES = {
  vodGb: cnbcBody({
    symbol: 'VOD-GB',
    last: '122.05',
    code: '0',
    name: 'Vodafone Group PLC',
    last_time: '2026-10-16',
    reg_last_time: '2026-10-16T16:59:21.000+0100',
    exchange: 'London Stock Exchange',
    currencyCode: 'GBp',
    timeZone: 'BST',
    altSymbol: 'VOD.L',
    curmktstatus: 'REG_MKT',
  }),
  aapl: cnbcBody({
    symbol: 'AAPL',
    last: '343.46',
    code: '0',
    name: 'Apple Inc.',
    last_time: '2026-10-16',
    reg_last_time: '2026-10-16T16:00:00.000-0400',
    exchange: 'NASDAQ',
    currencyCode: 'USD',
    timeZone: 'EDT',
    altSymbol: 'AAPL.O',
    curmktstatus: 'POST_MKT',
  }),
  unknown: cnbcBody({ symbol: 'NOPEXYZ', code: '1' }),
}

export { CNBC_QUOTE_FIXTURES, cnbcBody }
