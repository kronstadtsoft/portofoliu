import {
  type CurrencyCode,
  currencySeries,
  DEFAULT_ALERT_COOLDOWN_HOURS,
  DEFAULT_USER_SETTINGS,
  type FundContents,
  firedSentence,
  type HoldingKind,
  lexicalFromText,
  MS_PER_DAY,
  POLICY_TITLE,
  roundTo,
  STARTER_CHECKLIST_TEMPLATES,
  type TransactionType,
} from '@portfolio/shared'

/**
 * The ledger a visitor can look around in before joining, as the CMS would answer for a member.
 * Every company, account and price in it is invented, so nothing here can be taken for a quote or
 * an opinion on a real security. Dates count back from now, so it never looks abandoned.
 */

export type Doc = Readonly<Record<string, unknown>>

export interface SampleLedger {
  readonly settings: Doc
  readonly prices: readonly Doc[]
  readonly fxRates: readonly Doc[]
  /** The rows of each collection, by its path, made only when a page asks for them. */
  readonly collections: Readonly<Record<string, () => readonly Doc[]>>
}

const OWNER = 1

const PAST_DAYS = 420

/** Long enough for the oldest valuation of a note and the oldest purchase in dollars. */
const PRICED_DAYS = 600

/** Before the first purchase. */
const HISTORY_DAYS = 910

/** Rounded, and near enough to real ones that converted totals look sensible. */
const EUR_RATES = {
  USD: 1.12,
  GBP: 0.86,
  RON: 5.08,
  CHF: 0.94,
  JPY: 170,
  CAD: 1.58,
  AUD: 1.74,
  SEK: 11,
  NOK: 11.6,
  DKK: 7.46,
  PLN: 4.26,
  HUF: 390,
  CZK: 24.6,
  BRL: 6.2,
  CNY: 8.1,
  HKD: 8.7,
  IDR: 19_000,
  ILS: 3.8,
  INR: 100,
  ISK: 145,
  KRW: 1680,
  MXN: 20.8,
  MYR: 4.7,
  NZD: 2,
  PHP: 65,
  SGD: 1.5,
  THB: 36.5,
  TRY: 48,
  ZAR: 19.6,
} as const satisfies Record<Exclude<CurrencyCode, 'EUR'>, number>

const QUOTES = {
  'WORLD.DEMO': { price: 118.4, currency: 'EUR' },
  'NWR.DEMO': { price: 64.8, currency: 'EUR' },
  'HRBR.DEMO': { price: 214.5, currency: 'USD' },
  'MDW.DEMO': { price: 20.9, currency: 'EUR' },
  'GOLD.DEMO': { price: 2310, currency: 'EUR' },
} as const satisfies Record<string, { price: number; currency: CurrencyCode }>

type SampleSymbol = keyof typeof QUOTES

const SAMPLE_SYMBOLS = Object.keys(QUOTES) as SampleSymbol[]

/** A line that moves like a market does: slow waves with quick ones on them, and 0 today. */
const wobble = (days: number): number =>
  Math.sin(days / 9) * 0.7 + Math.sin(days / 2.3) * 0.2 + Math.sin(days * 1.7) * 0.1

/** What a symbol cost some days ago: a slow rise, ending at its price now. */
const priceAgo = (symbol: SampleSymbol, days: number): number =>
  roundTo(QUOTES[symbol].price * (1 - days * 0.0003 + wobble(days) * 0.05), 2)

const CHECKLIST = [
  'I can explain how it makes money',
  'It earned a profit in each of the last five years',
  'Its debt is below three years of profit',
  'Managers own shares they bought themselves',
]

const checklist = (...met: readonly boolean[]) =>
  CHECKLIST.map((label, index) => ({
    key: `item-${index}`,
    label,
    checked: met[index] === true,
    note: null,
  }))

const inEuro = (amount: number, currency: CurrencyCode): number =>
  currency === 'EUR' ? amount : amount / EUR_RATES[currency]

interface SampleHolding {
  readonly name: string
  readonly kind: HoldingKind
  readonly account?: number
  readonly symbol?: SampleSymbol
  readonly quantity?: number
  readonly cost?: readonly [number, CurrencyCode]
  /** A value written by hand, and how many days ago. */
  readonly worth?: readonly [number, CurrencyCode, number]
  readonly notes?: string
  readonly sectors?: Readonly<Record<string, number>>
  readonly countries?: Readonly<Record<string, number>>
  readonly contents?: FundContents
}

const HOLDINGS: readonly SampleHolding[] = [
  {
    name: 'World Index Fund',
    kind: 'etf',
    account: 1,
    symbol: 'WORLD.DEMO',
    quantity: 420,
    cost: [38_640, 'EUR'],
    sectors: {
      technology: 26,
      financials: 17,
      industrials: 11,
      'consumer-cyclical': 10,
      'health-care': 9,
      communication: 8,
      'consumer-staples': 6,
      energy: 4,
      materials: 3,
      utilities: 3,
      'real-estate': 2,
    },
    countries: { US: 64, JP: 6, GB: 4, CA: 3, FR: 3, CH: 2, DE: 2 },
    // Invented companies, two of which are also owned directly.
    contents: [
      { name: 'Harbor Software', weight: 6.2, ticker: 'HRBR' },
      { name: 'Lumen Devices', weight: 5.4 },
      { name: 'Cedar Bank', weight: 3.1 },
      { name: 'Orchard Pharma', weight: 2.6 },
      { name: 'Northwind Rail', weight: 1.9, ticker: 'NWR' },
      { name: 'Meridian Foods', weight: 1.4 },
      { name: 'Summit Energy', weight: 1.2 },
    ],
  },
  {
    name: 'Northwind Rail',
    kind: 'stock',
    account: 1,
    symbol: 'NWR.DEMO',
    quantity: 180,
    cost: [9900, 'EUR'],
    notes: 'Bought in two parts.',
    sectors: { industrials: 100 },
    countries: { DE: 100 },
  },
  {
    name: 'Harbor Software',
    kind: 'stock',
    account: 1,
    symbol: 'HRBR.DEMO',
    quantity: 65,
    cost: [11_050, 'USD'],
    sectors: { technology: 100 },
    countries: { US: 100 },
  },
  {
    name: 'Government bond 2031',
    kind: 'bond',
    account: 1,
    worth: [15_000, 'EUR', 20],
    cost: [14_700, 'EUR'],
  },
  {
    name: 'Gold coins',
    kind: 'gold',
    symbol: 'GOLD.DEMO',
    quantity: 4,
    cost: [7200, 'EUR'],
  },
  { name: 'Savings', kind: 'cash', account: 2, worth: [62_000, 'RON', 6] },
  {
    name: 'Apartment',
    kind: 'real-estate',
    account: 3,
    worth: [165_000, 'EUR', 230],
    cost: [128_000, 'EUR'],
  },
  { name: 'Mortgage', kind: 'liability', account: 3, worth: [74_500, 'EUR', 12] },
]

const netValueOf = ({ kind, symbol, quantity = 1, worth }: SampleHolding): number => {
  const [amount, currency] =
    symbol === undefined
      ? (worth ?? ([0, 'EUR'] as const))
      : ([QUOTES[symbol].price * quantity, QUOTES[symbol].currency] as const)
  return inEuro(amount, currency) * (kind === 'liability' ? -1 : 1)
}

const NET_WORTH = HOLDINGS.reduce((sum, holding) => sum + netValueOf(holding), 0)

/** The net worth some days ago: a steady rise that ends just below today's. */
const netWorthAgo = (days: number): number => {
  const wave = wobble(days) * 0.009 + Math.sin(days / 31) * 0.011
  return roundTo(NET_WORTH * (1 - days * 0.000_32 - wave - 0.003), 2)
}

/** Every period that a summary covers starts within these days. */
const VALUED_DAYS = 75

const SAVINGS = 'Savings'

/** Each holding some days ago, adding up to the total of that day: the savings take the rest. */
const valuedAgo = (days: number, total: number): readonly Doc[] => {
  const rows = HOLDINGS.map((holding, index) => {
    const { name, kind, symbol, quantity = 1, worth } = holding
    const currency = symbol === undefined ? (worth?.[1] ?? 'EUR') : QUOTES[symbol].currency
    const value =
      symbol === undefined
        ? Math.abs(netValueOf(holding))
        : inEuro(priceAgo(symbol, days) * quantity, currency)
    return { holdingId: index + 1, name, kind, symbol, quantity, currency, value }
  })
  const rest = rows.reduce(
    (left, { name, kind, value }) =>
      name === SAVINGS ? left : left - value * (kind === 'liability' ? -1 : 1),
    total,
  )
  return rows.map(({ symbol, currency, ...row }) => {
    const value = row.name === SAVINGS ? rest : row.value
    return {
      ...row,
      symbol: symbol ?? null,
      valuation: symbol === undefined ? 'manual' : 'price-feed',
      unitMultiplier: 1,
      nativeCurrency: currency,
      nativeValue: value / inEuro(1, currency),
      value,
    }
  })
}

const ACCOUNTS = [
  { name: 'Long-term portfolio', institution: 'Example Broker', type: 'broker', currency: 'EUR' },
  { name: 'Everyday bank', institution: 'Example Bank', type: 'bank', currency: 'RON' },
  { name: 'Home', institution: null, type: 'property', currency: 'EUR' },
]

const TAGS = ['Infrastructure', 'Software', 'Consumer'].map((name, index) => ({
  id: index + 1,
  owner: OWNER,
  name,
  color: null,
}))

interface SampleEntry {
  readonly holding: number
  readonly daysAgo: number
  readonly type: TransactionType
  readonly quantity?: number
  readonly amount: number
  readonly currency?: CurrencyCode
  readonly taxWithheld?: number
}

/** What one unit paid, by how many days ago. The fund keeps its dividends. */
const PAYOUTS: Readonly<Record<string, readonly (readonly [days: number, amount: number])[]>> = {
  'NWR.DEMO': [
    [12, 1.25],
    [128, 1.2],
    [377, 1.15],
  ],
  'HRBR.DEMO': [
    [40, 0.45],
    [131, 0.45],
    [222, 0.4],
    [313, 0.4],
  ],
}

/** The purchases add up to the quantity and the cost of each holding. */
const TRANSACTIONS: readonly SampleEntry[] = [
  { holding: 1, daysAgo: 900, type: 'buy', quantity: 250, amount: 22_100 },
  { holding: 1, daysAgo: 410, type: 'buy', quantity: 170, amount: 16_540 },
  { holding: 2, daysAgo: 700, type: 'buy', quantity: 80, amount: 4080 },
  { holding: 2, daysAgo: 300, type: 'buy', quantity: 100, amount: 5820 },
  { holding: 2, daysAgo: 110, type: 'dividend', amount: 216, taxWithheld: 24 },
  { holding: 3, daysAgo: 520, type: 'buy', quantity: 65, amount: 11_050, currency: 'USD' },
  { holding: 4, daysAgo: 390, type: 'buy', quantity: 1, amount: 14_700 },
  { holding: 4, daysAgo: 60, type: 'interest', amount: 480 },
  { holding: 5, daysAgo: 640, type: 'buy', quantity: 4, amount: 7200 },
  { holding: 7, daysAgo: 1900, type: 'buy', quantity: 1, amount: 128_000 },
]

const METHODOLOGY =
  'I buy businesses I can explain, at a price that leaves room for me to be wrong.\n\n' +
  'Before I buy, I write a note with a value per share and wait for a price at least a quarter ' +
  'below it.\n\n' +
  'No single company is more than a tenth of what I own. Most of the money sits in one broad fund.\n\n' +
  'I sell when the reason I bought is gone, not when the price falls.'

const FIRST_METHODOLOGY =
  'I buy businesses I can explain, at a price that leaves room for me to be wrong.\n\n' +
  'No single company is more than a fifth of what I own.'

export function sampleLedger(now: Date): SampleLedger {
  const at = (days: number): string => new Date(now.getTime() + days * MS_PER_DAY).toISOString()
  const day = (days: number): string => `${at(days).slice(0, 10)}T00:00:00.000Z`
  const checked = now.toISOString()
  const saved = { createdAt: at(-900), updatedAt: at(-3) }

  const holdings = (): readonly Doc[] =>
    HOLDINGS.map(({ name, kind, account, symbol, quantity, cost, worth, ...written }, index) => ({
      id: index + 1,
      owner: OWNER,
      name,
      kind,
      account: account ?? null,
      valuation: symbol === undefined ? 'manual' : 'price-feed',
      lifecycle: 'active',
      symbol: symbol ?? null,
      unitMultiplier: 1,
      quantity: quantity ?? 1,
      costBasis: cost === undefined ? null : { amount: cost[0], currency: cost[1] },
      manualValue:
        worth === undefined ? null : { amount: worth[0], currency: worth[1], asOf: at(-worth[2]) },
      closedAt: null,
      ...written,
      ...saved,
    }))

  const note = (id: number, fields: Doc): Doc => ({ id, owner: OWNER, ...saved, ...fields })

  const research = (): readonly Doc[] => [
    note(1, {
      company: 'Northwind Rail',
      ticker: 'NWR',
      quoteSymbol: 'NWR.DEMO',
      status: 'owned',
      tags: [TAGS[0]],
      description: 'An invented company that runs freight trains between ports and factories.',
      thesis: lexicalFromText(
        'The tracks are already built, so each extra train adds more profit than cost.',
      ),
      bullCase: lexicalFromText('More freight moves from roads to rail.'),
      bearCase: lexicalFromText('A long strike, or a recession that empties the trains.'),
      intrinsicValue: { valuePerShare: 88, currency: 'EUR', method: 'dcf', asOf: at(-40) },
      buyZone: {
        low: 52,
        high: 66,
        currency: 'EUR',
        rationaleNote: 'At least a quarter below the value per share.',
        derivedFromValue: { value: 88, basis: 'point' },
      },
      scenarios: [
        { name: 'Bear', valuePerShare: 48, probabilityPct: 25, note: 'Freight falls by a tenth' },
        { name: 'Base', valuePerShare: 88, probabilityPct: 50, note: null },
        { name: 'Bull', valuePerShare: 118, probabilityPct: 25, note: 'A second port opens' },
      ],
      expectedReturn: { annualizedPct: 9, horizonYears: 5, notes: null },
      checklistItems: checklist(true, true, true),
      indicators: { pe: 13.4, fcfYield: 6.1, roic: 11.8 },
      updates: [
        {
          id: 'u1',
          date: at(-34),
          note: 'Half-year report read. Volumes are up and debt is lower.',
          priceAtUpdate: priceAgo('NWR.DEMO', 34),
        },
      ],
    }),
    note(2, {
      company: 'Harbor Software',
      ticker: 'HRBR',
      quoteSymbol: 'HRBR.DEMO',
      status: 'owned',
      tags: [TAGS[1]],
      description: 'An invented company that sells planning software to ports.',
      thesis: lexicalFromText('Customers rarely leave, because the software runs their day.'),
      intrinsicValue: { valuePerShare: 205, currency: 'USD', asOf: at(-15) },
      // The value moved after the zone was set, so the note asks for the zone to be confirmed.
      buyZone: {
        low: 130,
        high: 160,
        currency: 'USD',
        derivedFromValue: { value: 190, basis: 'point' },
        stale: true,
      },
      checklistItems: checklist(true, true, false, true),
    }),
    note(3, {
      company: 'Meadow Foods',
      ticker: 'MDW',
      quoteSymbol: 'MDW.DEMO',
      status: 'researching',
      tags: [TAGS[2]],
      description: 'An invented maker of bread and dairy.',
      intrinsicValue: { valuePerShare: 24, currency: 'EUR', asOf: at(-8) },
      buyZone: {
        low: 15,
        high: 19,
        currency: 'EUR',
        derivedFromValue: { value: 24, basis: 'point' },
      },
      checklistItems: checklist(true),
    }),
  ]

  /** What the first note was worth over time, each save with the reason given for it. */
  const researchVersions = (): readonly Doc[] =>
    (
      [
        [200, 74, 'First estimate.'],
        [120, 81, 'Two more customers signed long contracts.'],
        [40, 88, 'Debt fell faster than expected.'],
      ] as const
    ).map(([days, valuePerShare, revisionReason], index) => ({
      id: index + 1,
      parent: 1,
      updatedAt: at(-days),
      version: {
        owner: OWNER,
        intrinsicValue: { valuePerShare, currency: 'EUR' },
        revisionReason,
        updatedAt: at(-days),
      },
    }))

  const events = (): readonly Doc[] => {
    const [rail, apartment, meadow] = [holdings()[1], holdings()[6], research()[2]]
    return [
      {
        title: 'Read the Northwind Rail half-year report',
        date: day(-34),
        type: 'earnings',
        done: true,
        holding: rail,
      },
      {
        title: 'Northwind Rail annual results',
        date: day(6),
        type: 'earnings',
        notes: 'Compare freight volumes with the half-year report.',
        holding: rail,
      },
      {
        title: 'Update the apartment value',
        date: day(12),
        type: 'checkpoint',
        holding: apartment,
      },
      {
        title: 'Meadow Foods shareholder meeting',
        date: day(27),
        type: 'agm',
        research: meadow,
      },
    ].map((event, index) => ({ id: index + 1, owner: OWNER, done: false, ...saved, ...event }))
  }

  const alerts = (): readonly Doc[] =>
    [
      { rule: 'enters-buy-zone', research: 1, holding: null, lastFiredAt: at(-1) },
      { rule: 'crosses-above', threshold: 240, currency: 'USD', holding: 3, research: null },
    ].map((alert, index) => ({
      id: index + 1,
      owner: OWNER,
      active: true,
      cooldownHours: DEFAULT_ALERT_COOLDOWN_HOURS,
      ...saved,
      ...alert,
    }))

  const alertEvents = (): readonly Doc[] => {
    const price = priceAgo('NWR.DEMO', 1)
    return [
      {
        id: 1,
        owner: OWNER,
        alert: alerts()[0],
        message: firedSentence({
          rule: 'enters-buy-zone',
          symbol: 'NWR.DEMO',
          price: price.toFixed(2),
          currency: 'EUR',
        }),
        price,
        currency: 'EUR',
        firedAt: at(-1),
        acknowledgedAt: null,
      },
    ]
  }

  const transactions = (): readonly Doc[] =>
    TRANSACTIONS.map(({ daysAgo, quantity = null, currency = 'EUR', ...entry }, index) => ({
      id: index + 1,
      owner: OWNER,
      ...entry,
      date: day(-daysAgo),
      quantity,
      currency,
      changesHolding: false,
      notes: null,
      createdAt: at(-daysAgo),
      updatedAt: at(-daysAgo),
    }))

  const policy = (body: string, updatedAt: string): Doc => ({
    owner: OWNER,
    title: POLICY_TITLE,
    status: 'current',
    body: lexicalFromText(body),
    updatedAt,
  })

  return {
    settings: {
      id: 1,
      owner: OWNER,
      ...DEFAULT_USER_SETTINGS,
      allocationTargets: { equities: 40, property: 35, bonds: 10, gold: 5, cash: 10 },
      ...saved,
    },
    prices: SAMPLE_SYMBOLS.map((symbol) => ({
      symbol,
      ...QUOTES[symbol],
      fetchedAt: checked,
      checkedAt: checked,
      ...(symbol === 'NWR.DEMO' ? { dividendDay: day(-12), dividendAmount: 1.25 } : {}),
    })),
    fxRates: Object.entries(EUR_RATES).map(([quote, rate]) => ({
      base: 'EUR',
      quote,
      rate,
      fetchedAt: checked,
      checkedAt: checked,
    })),
    collections: {
      // No index, because its real values must not stand beside invented ones.
      'market-history': () => [
        {
          id: 1,
          series: currencySeries('USD'),
          days: Object.fromEntries(
            Array.from({ length: PRICED_DAYS }, (_, days) => [
              at(-days).slice(0, 10),
              roundTo(EUR_RATES.USD * (1 - wobble(days) * 0.02), 4),
            ]),
          ),
        },
      ],
      'price-history': () =>
        SAMPLE_SYMBOLS.map((symbol, index) => ({
          id: index + 1,
          symbol,
          currency: QUOTES[symbol].currency,
          days: Object.fromEntries(
            Array.from({ length: HISTORY_DAYS }, (_, days) => [
              at(-days).slice(0, 10),
              priceAgo(symbol, days),
            ]),
          ),
          updatedAt: checked,
          payouts: Object.fromEntries(
            (PAYOUTS[symbol] ?? []).map(([days, amount]) => [at(-days).slice(0, 10), amount]),
          ),
        })),
      accounts: () =>
        ACCOUNTS.map((account, index) => ({
          id: index + 1,
          owner: OWNER,
          ...account,
          archived: false,
          ...saved,
        })),
      holdings,
      research,
      'research/versions': researchVersions,
      tags: () => TAGS,
      events,
      alerts,
      'alert-events': alertEvents,
      transactions,
      policies: () => [{ id: 1, ...policy(METHODOLOGY, at(-60)) }],
      'policies/versions': () =>
        [policy(FIRST_METHODOLOGY, at(-380)), policy(METHODOLOGY, at(-60))].map(
          (version, index) => ({
            id: index + 1,
            parent: 1,
            updatedAt: version['updatedAt'],
            version,
          }),
        ),
      'checklist-templates': () =>
        STARTER_CHECKLIST_TEMPLATES.map((template, index) => ({
          id: index + 1,
          owner: OWNER,
          ...template,
          ...saved,
        })),
      snapshots: () =>
        Array.from({ length: PAST_DAYS }, (_, index) => ({
          id: index + 1,
          owner: OWNER,
          date: day(-(index + 1)),
          totalValue: netWorthAgo(index + 1),
          baseCurrency: 'EUR',
          unvaluedCount: 0,
          breakdown:
            index < VALUED_DAYS ? { holdings: valuedAgo(index + 1, netWorthAgo(index + 1)) } : null,
          // Measured at the end of its day, as the nightly run does.
          updatedAt: day(-(index + 1)).replace('T00', 'T21'),
        })),
      prices: () =>
        SAMPLE_SYMBOLS.flatMap((symbol) =>
          Array.from({ length: PRICED_DAYS }, (_, days) => ({
            symbol,
            price: priceAgo(symbol, days),
            currency: QUOTES[symbol].currency,
            fetchedAt: at(-days),
          })),
        ),
    },
  }
}
