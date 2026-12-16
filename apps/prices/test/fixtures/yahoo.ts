const YAHOO_CHART_FIXTURES = {
  aapl: {
    chart: {
      result: [
        {
          meta: {
            currency: 'USD',
            symbol: 'AAPL',
            exchangeName: 'NMS',
            fullExchangeName: 'NasdaqGS',
            instrumentType: 'EQUITY',
            regularMarketTime: 1_785_528_001,
            regularMarketPrice: 308.91,
            longName: 'Apple Inc.',
            timezone: 'EDT',
            exchangeTimezoneName: 'America/New_York',
          },
        },
      ],
      error: null,
    },
  },
  asmlAs: {
    chart: {
      result: [
        {
          meta: {
            currency: 'EUR',
            symbol: 'ASML.AS',
            exchangeName: 'AMS',
            fullExchangeName: 'Amsterdam',
            instrumentType: 'EQUITY',
            regularMarketTime: 1_785_512_234,
            regularMarketPrice: 1434.2,
            longName: 'ASML Holding N.V.',
            timezone: 'CEST',
            exchangeTimezoneName: 'Europe/Amsterdam',
          },
        },
      ],
      error: null,
    },
  },
  tlvRo: {
    chart: {
      result: [
        {
          meta: {
            currency: 'RON',
            symbol: 'TLV.RO',
            exchangeName: 'BVB',
            fullExchangeName: 'BVB',
            instrumentType: 'EQUITY',
            regularMarketTime: 1_785_509_580,
            regularMarketPrice: 36.9,
            longName: 'Banca Transilvania S.A.',
            timezone: 'EEST',
            exchangeTimezoneName: 'Europe/Bucharest',
          },
        },
      ],
      error: null,
    },
  },
  goldFuture: {
    chart: {
      result: [
        {
          meta: {
            currency: 'USD',
            symbol: 'GC=F',
            exchangeName: 'CMX',
            fullExchangeName: 'COMEX',
            instrumentType: 'FUTURE',
            regularMarketTime: 1_785_531_594,
            regularMarketPrice: 4098.6,
            timezone: 'EDT',
            exchangeTimezoneName: 'America/New_York',
          },
        },
      ],
      error: null,
    },
  },
  vodL: {
    chart: {
      result: [
        {
          meta: {
            currency: 'GBp',
            symbol: 'VOD.L',
            exchangeName: 'LSE',
            fullExchangeName: 'LSE',
            instrumentType: 'EQUITY',
            regularMarketTime: 1_785_516_465,
            regularMarketPrice: 117.85,
            longName: 'Vodafone Group Public Limited Company',
            timezone: 'BST',
            exchangeTimezoneName: 'Europe/London',
          },
        },
      ],
      error: null,
    },
  },
  vodLOct16: {
    chart: {
      result: [
        {
          meta: {
            currency: 'GBp',
            symbol: 'VOD.L',
            exchangeName: 'LSE',
            fullExchangeName: 'LSE',
            instrumentType: 'EQUITY',
            regularMarketTime: 1_792_166_413,
            regularMarketPrice: 122.05,
            longName: 'Vodafone Group Public Limited Company',
            timezone: 'BST',
            exchangeTimezoneName: 'Europe/London',
          },
        },
      ],
      error: null,
    },
  },
  tlvBare: {
    chart: {
      result: [
        {
          meta: {
            currency: null,
            symbol: 'TLV',
            exchangeName: 'NMS',
            fullExchangeName: 'NasdaqGS',
            instrumentType: 'ECNQUOTE',
            regularMarketTime: null,
            timezone: 'EDT',
            exchangeTimezoneName: 'America/New_York',
          },
        },
      ],
      error: null,
    },
  },
} as const

export { YAHOO_CHART_FIXTURES }
