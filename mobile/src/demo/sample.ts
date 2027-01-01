import {
  type CurrencyCode,
  DEFAULT_ALERT_COOLDOWN_HOURS,
  DEFAULT_USER_SETTINGS,
  type ExposedHolding,
  type ExposureField,
  effectiveValuation,
  type FiredAlertLine,
  type FundContents,
  firedSentence,
  type LatestMarket,
  type LedgerTransaction,
  lexicalFromText,
  MS_PER_DAY,
  type NetWorthFxRate,
  type NetWorthPrice,
  type PayoutHistory,
  POLICY_TITLE,
  type ResearchStatus,
  researchAlertsPath,
  roundTo,
  type ValuationStamp,
} from '@portfolio/shared'
import type {
  AccountItem,
  AlertRow,
  EventDetailView,
  MethodologyDoc,
  MobileUser,
  RawHoldingDoc,
  ResearchChecklistRow,
  ResearchDetailData,
  ResearchScenarioRow,
  SettingsData,
  ValueRevision,
} from '@/lib/types'

/**
 * The ledger the demo opens with. Every company, account and price in it is invented, so nothing
 * here can be taken for a quote or an opinion on a real security.
 */

export const DEMO_USER: MobileUser = {
  id: 1,
  email: 'demo@example.com',
  name: 'Demo',
  role: 'member',
  status: 'active',
  verified: true,
  plan: 'free',
  hasPassword: false,
  providers: [],
}

export type Settings = SettingsData['settings']

export interface StoredAlert extends Omit<AlertRow, 'obstacle' | 'paused'> {
  readonly active: boolean
  readonly holding: number | null
  readonly research: number | null
}

export interface StoredArtifact extends Omit<ResearchDetailData['artifacts'][number], 'filesize'> {
  readonly research: number
  readonly mimeType: string
  readonly bytes: Uint8Array<ArrayBuffer>
}

export interface StoredNote {
  readonly id: number
  readonly company: string
  readonly ticker: string | null
  readonly quoteSymbol: string | null
  readonly status: ResearchStatus
  readonly tags: ResearchDetailData['tags']
  readonly description: string | null
  readonly thesis: unknown
  readonly bullCase: unknown
  readonly bearCase: unknown
  readonly intrinsicValue: {
    readonly valuePerShare: number | null
    readonly currency: string | null
    readonly asOf: string | null
  }
  readonly buyZone: {
    readonly low: number | null
    readonly high: number | null
    readonly currency: string | null
    readonly rationaleNote?: string | null
  }
  /** The valuation the buy zone was set against. */
  readonly zoneStamp: ValuationStamp | null
  /** The values per share before this one, oldest first. */
  readonly earlierValues: readonly ValueRevision[]
  readonly revisionReason: string | null
  /** The currency of its last value, kept while it has none. */
  readonly valuedIn: string | null
  /** It was once valued in another currency. */
  readonly otherCurrency: boolean
  readonly scenarios: readonly (Omit<ResearchScenarioRow, 'id'> & { readonly id?: string })[]
  readonly expectedReturn: ResearchDetailData['expectedReturn']
  readonly checklistItems: readonly ResearchChecklistRow[]
  readonly indicators: ResearchDetailData['indicators']
  readonly updates: ResearchDetailData['updates']
  readonly updatedAt: string
}

export interface StoredVersion extends Omit<MethodologyDoc, 'updatedAt'> {
  readonly parent: number
  readonly savedAt: string
}

export interface StoredEvent extends Omit<EventDetailView, 'holdingId' | 'researchId'> {
  readonly holding: number | null
  readonly research: number | null
}

export interface DayTotal {
  readonly date: string
  readonly value: number
}

export type Exposure = Pick<ExposedHolding, ExposureField>

export interface DemoStore {
  accounts: AccountItem[]
  holdings: RawHoldingDoc[]
  notes: StoredNote[]
  events: StoredEvent[]
  /** Every save of the methodology, oldest first. The last one of a document is the document. */
  methodology: StoredVersion[]
  alerts: StoredAlert[]
  inbox: FiredAlertLine[]
  artifacts: StoredArtifact[]
  transactions: LedgerTransaction[]
  /** What the member wrote for a holding, by its id. */
  exposure: ReadonlyMap<number, Exposure>
  /** The largest companies of a fund, by its holding. */
  contents: ReadonlyMap<number, FundContents>
  /** The latest dividend of a symbol. */
  dividends: LatestMarket['dividends']
  /** The dividends of each symbol so far, for one unit. */
  payouts: ReadonlyMap<string, PayoutHistory>
  /** The latest day the member said not to record, by holding. */
  skipped: ReadonlyMap<number, string>
  settings: Settings
  prices: ReadonlyMap<string, NetWorthPrice>
  fxRates: readonly NetWorthFxRate[]
}

export const BLANK_NOTE: Omit<StoredNote, 'id' | 'updatedAt'> = {
  company: '',
  ticker: null,
  quoteSymbol: null,
  status: 'watchlist',
  tags: [],
  description: null,
  thesis: null,
  bullCase: null,
  bearCase: null,
  intrinsicValue: { valuePerShare: null, currency: null, asOf: null },
  buyZone: { low: null, high: null, currency: null },
  zoneStamp: null,
  earlierValues: [],
  revisionReason: null,
  valuedIn: null,
  otherCurrency: false,
  scenarios: [],
  expectedReturn: { annualizedPct: null, horizonYears: null, notes: null },
  checklistItems: [],
  indicators: [],
  updates: [],
}

export const BLANK_HOLDING: Omit<RawHoldingDoc, 'id' | 'updatedAt'> = {
  name: '',
  accountId: null,
  kind: 'stock',
  valuation: 'price-feed',
  lifecycle: 'active',
  symbol: null,
  unitMultiplier: 1,
  quantity: 1,
  costBasis: null,
  manualValue: null,
  manualValueAsOf: null,
  closedAt: null,
  notes: null,
}

/** Rounded, and near enough to real ones that converted totals look sensible. */
const EUR_RATES: Record<Exclude<CurrencyCode, 'EUR'>, number> = {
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
}

const PAST_DAYS = 420

const CHECKLIST = [
  'I can explain how it makes money',
  'It earned a profit in each of the last five years',
  'Its debt is below three years of profit',
  'Managers own shares they bought themselves',
]

const checklist = (checked: readonly boolean[]): ResearchChecklistRow[] =>
  CHECKLIST.map((label, index) => ({
    key: `item-${index}`,
    label,
    checked: checked[index] === true,
    note: null,
  }))

/** Earlier totals of a ledger worth `today`: a steady rise with small waves in it. */
export function pastDays(now: Date, today: number): DayTotal[] {
  return Array.from({ length: PAST_DAYS }, (_, index) => {
    const ago = PAST_DAYS - index
    const wave = Math.sin(ago / 9) * 0.006 + Math.sin(ago / 31) * 0.011
    return {
      date: `${new Date(now.getTime() - ago * MS_PER_DAY).toISOString().slice(0, 10)}T00:00:00.000Z`,
      value: roundTo(today * (1 - ago * 0.000_32 + wave - 0.003), 2),
    }
  })
}

export function sampleLedger(now: Date): DemoStore {
  const at = (days: number): string => new Date(now.getTime() + days * MS_PER_DAY).toISOString()
  const dayAt = (days: number): string => at(days).slice(0, 10)
  const updatedAt = at(-3)
  const checked = now.toISOString()

  const price = (symbol: string, amount: number, currency: NetWorthPrice['currency']) =>
    [
      symbol,
      { symbol, price: amount, currency, fetchedAt: checked, checkedAt: checked, source: null },
    ] as const
  const paid = (
    symbol: string,
    currency: CurrencyCode,
    byDaysAgo: Readonly<Record<number, number>>,
  ): readonly [string, PayoutHistory] => [
    symbol,
    {
      currency,
      payouts: Object.fromEntries(
        Object.entries(byDaysAgo).map(([daysAgo, amount]) => [dayAt(-Number(daysAgo)), amount]),
      ),
      readAt: checked,
    },
  ]
  const rate = (quote: NetWorthFxRate['quote'], value: number): NetWorthFxRate => ({
    base: 'EUR',
    quote,
    rate: value,
    fetchedAt: checked,
    checkedAt: checked,
  })
  const account = (
    id: number,
    name: string,
    institution: string | null,
    type: string,
    currency: AccountItem['currency'],
  ): AccountItem => ({ id, name, institution, type, currency, archived: false, updatedAt })
  const holding = (
    id: number,
    fields: Partial<RawHoldingDoc> & Pick<RawHoldingDoc, 'name' | 'kind'>,
  ): RawHoldingDoc => ({ ...BLANK_HOLDING, ...fields, id, updatedAt })
  const byHand = (amount: number, currency: 'EUR' | 'RON', daysAgo: number) => ({
    valuation: 'manual' as const,
    manualValue: { amount, currency },
    manualValueAsOf: at(-daysAgo),
  })
  const note = (
    id: number,
    fields: Partial<StoredNote> & Pick<StoredNote, 'company'>,
  ): StoredNote => {
    const written = { ...BLANK_NOTE, ...fields, id, updatedAt }
    return { ...written, zoneStamp: written.zoneStamp ?? effectiveValuation(written) }
  }

  const entry = (
    id: number,
    holdingId: number,
    daysAgo: number,
    fields: Pick<LedgerTransaction, 'type' | 'quantity' | 'amount'>,
  ): LedgerTransaction => ({
    ...fields,
    id,
    holdingId,
    day: dayAt(-daysAgo),
    currency: 'EUR',
    taxWithheld: null,
    changesHolding: false,
    notes: null,
    recordedAt: at(-daysAgo),
    updatedAt: at(-daysAgo),
  })

  return {
    accounts: [
      account(1, 'Long-term portfolio', 'Example Broker', 'broker', 'EUR'),
      account(2, 'Everyday bank', 'Example Bank', 'bank', 'RON'),
      account(3, 'Home', null, 'property', 'EUR'),
    ],
    holdings: [
      holding(1, {
        name: 'World Index Fund',
        kind: 'etf',
        accountId: 1,
        symbol: 'WORLD.DEMO',
        quantity: 420,
        costBasis: { amount: 38_640, currency: 'EUR' },
      }),
      holding(2, {
        name: 'Northwind Rail',
        kind: 'stock',
        accountId: 1,
        symbol: 'NWR.DEMO',
        quantity: 180,
        costBasis: { amount: 9900, currency: 'EUR' },
        notes: 'Bought in two parts.',
      }),
      holding(3, {
        name: 'Harbor Software',
        kind: 'stock',
        accountId: 1,
        symbol: 'HRBR.DEMO',
        quantity: 65,
        costBasis: { amount: 11_050, currency: 'USD' },
      }),
      holding(4, {
        name: 'Government bond 2031',
        kind: 'bond',
        accountId: 1,
        ...byHand(15_000, 'EUR', 20),
        costBasis: { amount: 14_700, currency: 'EUR' },
      }),
      holding(5, {
        name: 'Gold coins',
        kind: 'gold',
        symbol: 'GOLD.DEMO',
        quantity: 4,
        costBasis: { amount: 7200, currency: 'EUR' },
      }),
      holding(6, {
        name: 'Savings',
        kind: 'cash',
        accountId: 2,
        ...byHand(62_000, 'RON', 6),
      }),
      holding(7, {
        name: 'Apartment',
        kind: 'real-estate',
        accountId: 3,
        ...byHand(165_000, 'EUR', 230),
        costBasis: { amount: 128_000, currency: 'EUR' },
      }),
      holding(8, {
        name: 'Mortgage',
        kind: 'liability',
        accountId: 3,
        ...byHand(74_500, 'EUR', 12),
      }),
    ],
    methodology: [
      {
        id: 1,
        text:
          'I buy businesses I can explain, at a price that leaves room for me to be wrong.\n\n' +
          'No single company is more than a fifth of what I own.',
        days: -380,
      },
      {
        id: 2,
        text:
          'I buy businesses I can explain, at a price that leaves room for me to be wrong.\n\n' +
          '## Position sizing\n\n' +
          'No single company is more than a tenth of what I own. Most of the money sits in one ' +
          'broad fund.\n\n' +
          '## Sell rules\n\n' +
          'I sell when the reason I bought is gone, not when the price falls.',
        days: -60,
      },
    ].map(({ id, text, days }) => ({
      id,
      parent: 1,
      title: POLICY_TITLE,
      status: 'current' as const,
      body: lexicalFromText(text),
      savedAt: at(days),
    })),
    notes: [
      note(1, {
        company: 'Northwind Rail',
        ticker: 'NWR',
        quoteSymbol: 'NWR.DEMO',
        status: 'owned',
        tags: [{ id: 1, name: 'Infrastructure', color: null }],
        description: 'An invented company that runs freight trains between ports and factories.',
        thesis: lexicalFromText(
          'The tracks are already built, so each extra train adds more profit than cost.',
        ),
        bullCase: lexicalFromText('More freight moves from roads to rail.'),
        bearCase: lexicalFromText('A long strike, or a recession that empties the trains.'),
        intrinsicValue: { valuePerShare: 88, currency: 'EUR', asOf: at(-40) },
        earlierValues: [
          { date: at(-400), value: 74, basis: 'point', reason: null },
          { date: at(-210), value: 81, basis: 'point', reason: 'The new terminal opened early.' },
        ],
        revisionReason: 'Volumes grew faster than I assumed.',
        buyZone: {
          low: 52,
          high: 66,
          currency: 'EUR',
          rationaleNote: 'At least a quarter below the value per share.',
        },
        scenarios: [
          { name: 'Bear', valuePerShare: 48, probabilityPct: 25, note: 'Freight falls by a tenth' },
          { name: 'Base', valuePerShare: 88, probabilityPct: 50, note: null },
          { name: 'Bull', valuePerShare: 118, probabilityPct: 25, note: 'A second port opens' },
        ],
        expectedReturn: { annualizedPct: 9, horizonYears: 5, notes: null },
        checklistItems: checklist([true, true, true, false]),
        indicators: [
          { label: 'P/E', value: 13.4, suffix: '' },
          { label: 'FCF yield', value: 6.1, suffix: '%' },
          { label: 'ROIC', value: 11.8, suffix: '%' },
        ],
        updates: [
          {
            id: 'u1',
            date: at(-34),
            note: 'Half-year report read. Volumes are up and debt is lower.',
            priceAtUpdate: 61.2,
          },
        ],
      }),
      note(2, {
        company: 'Harbor Software',
        ticker: 'HRBR',
        quoteSymbol: 'HRBR.DEMO',
        status: 'owned',
        tags: [{ id: 2, name: 'Software', color: null }],
        description: 'An invented company that sells planning software to ports.',
        thesis: lexicalFromText('Customers rarely leave, because the software runs their day.'),
        intrinsicValue: { valuePerShare: 205, currency: 'USD', asOf: at(-15) },
        buyZone: { low: 130, high: 160, currency: 'USD' },
        // The value moved after the zone was set, so the note asks for the zone to be confirmed.
        zoneStamp: { value: 190, basis: 'point' },
        checklistItems: checklist([true, true, false, true]),
      }),
      note(3, {
        company: 'Meadow Foods',
        ticker: 'MDW',
        quoteSymbol: 'MDW.DEMO',
        status: 'researching',
        tags: [{ id: 3, name: 'Consumer', color: null }],
        description: 'An invented maker of bread and dairy.',
        intrinsicValue: { valuePerShare: 24, currency: 'EUR', asOf: at(-8) },
        buyZone: { low: 15, high: 19, currency: 'EUR' },
        checklistItems: checklist([true, false, false, false]),
      }),
    ],
    events: [
      {
        id: 1,
        title: 'Northwind Rail annual results',
        date: dayAt(6),
        type: 'earnings',
        done: false,
        notes: 'Compare freight volumes with the half-year report.',
        holding: 2,
        research: null,
        updatedAt,
      },
      {
        id: 2,
        title: 'Update the apartment value',
        date: dayAt(12),
        type: 'checkpoint',
        done: false,
        notes: null,
        holding: 7,
        research: null,
        updatedAt,
      },
      {
        id: 3,
        title: 'Meadow Foods shareholder meeting',
        date: dayAt(27),
        type: 'agm',
        done: false,
        notes: null,
        holding: null,
        research: 3,
        updatedAt,
      },
    ],
    alerts: [
      {
        id: 1,
        rule: 'enters-buy-zone',
        threshold: null,
        currency: '',
        cooldownHours: DEFAULT_ALERT_COOLDOWN_HOURS,
        lastFiredAt: at(-1),
        active: true,
        holding: null,
        research: 1,
      },
      {
        id: 2,
        rule: 'crosses-above',
        threshold: 240,
        currency: 'USD',
        cooldownHours: DEFAULT_ALERT_COOLDOWN_HOURS,
        lastFiredAt: null,
        active: true,
        holding: 3,
        research: null,
      },
    ],
    inbox: [
      {
        id: 1,
        message: firedSentence({
          rule: 'enters-buy-zone',
          symbol: 'NWR.DEMO',
          price: '64.80',
          currency: 'EUR',
        }),
        price: 64.8,
        currency: 'EUR',
        firedAt: at(-1),
        ago: '',
        manageAt: researchAlertsPath(1),
      },
    ],
    artifacts: [
      {
        id: 1,
        research: 1,
        type: 'other',
        year: null,
        filename: 'northwind-rail-notes.txt',
        notes: null,
        mimeType: 'text/plain',
        bytes: new TextEncoder().encode(
          'Sample document. Northwind Rail is an invented company.\n',
        ),
      },
    ],
    transactions: [
      entry(1, 1, 900, { type: 'buy', quantity: 250, amount: 22_100 }),
      entry(2, 1, 410, { type: 'buy', quantity: 170, amount: 16_540 }),
      entry(3, 2, 700, { type: 'buy', quantity: 80, amount: 4080 }),
      entry(4, 2, 300, { type: 'buy', quantity: 100, amount: 5820 }),
      entry(5, 2, 185, { type: 'dividend', quantity: null, amount: 216 }),
    ],
    exposure: new Map<number, Exposure>([
      [
        1,
        {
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
        },
      ],
      [2, { sectors: { industrials: 100 }, countries: { DE: 100 } }],
    ]),
    contents: new Map([
      [
        1,
        [
          { name: 'Harbor Software', weight: 4.8 },
          { name: 'Cobalt Devices', weight: 4.1 },
          { name: 'Summit Bank', weight: 2.9 },
          { name: 'Lantern Health', weight: 2.2 },
          { name: 'Meadow Foods', weight: 1.6 },
          { name: 'Northwind Rail', weight: 1.1 },
        ],
      ],
    ]),
    dividends: new Map([['NWR.DEMO', { day: dayAt(-12), amount: 1.25, currency: 'EUR' }]]),
    payouts: new Map([
      paid('WORLD.DEMO', 'EUR', {}),
      paid('NWR.DEMO', 'EUR', { 12: 1.25, 194: 1.2, 377: 1.15, 559: 1.1 }),
      paid('HRBR.DEMO', 'USD', { 40: 0.45, 131: 0.45, 222: 0.4, 313: 0.4, 404: 0.4 }),
      paid('GOLD.DEMO', 'EUR', {}),
    ]),
    skipped: new Map(),
    settings: {
      ...DEFAULT_USER_SETTINGS,
      id: 1,
      targets: { equities: 40, property: 35, bonds: 10, gold: 5, cash: 10 },
    },
    prices: new Map([
      price('WORLD.DEMO', 118.4, 'EUR'),
      price('NWR.DEMO', 64.8, 'EUR'),
      price('HRBR.DEMO', 214.5, 'USD'),
      price('MDW.DEMO', 20.9, 'EUR'),
      price('GOLD.DEMO', 2310, 'EUR'),
      // Invented too. The search of the sample finds these listings.
      price('AAPL', 250, 'USD'),
      price('TLV.RO', 30, 'RON'),
      price('SXR8.DE', 600, 'EUR'),
      price('CSPX.L', 700, 'USD'),
    ]),
    fxRates: (Object.keys(EUR_RATES) as (keyof typeof EUR_RATES)[]).map((quote) =>
      rate(quote, EUR_RATES[quote]),
    ),
  }
}
