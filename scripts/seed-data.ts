import { STARTER_CHECKLIST_TEMPLATES } from '@portfolio/shared'

type IdMap = Record<string, number | undefined>

const today = new Date().toISOString()

const richText = (paragraphs: string[]): unknown => ({
  root: {
    type: 'root',
    format: '',
    indent: 0,
    version: 1,
    direction: 'ltr',
    children: paragraphs.map((text) => ({
      type: 'paragraph',
      format: '',
      indent: 0,
      version: 1,
      direction: 'ltr',
      textFormat: 0,
      children: [
        { type: 'text', text, format: 0, style: '', mode: 'normal', detail: 0, version: 1 },
      ],
    })),
  },
})

const SEEDED_NOTE = 'Seeded from scripts/seed.ts. Sample data — edit in the CMS.'

const idOf = (map: IdMap, key: string): number => {
  const id = map[key]

  if (id === undefined) {
    throw new Error(`Seed lookup failed: nothing was seeded under the key "${key}".`)
  }

  return id
}

const idsOf = (map: IdMap, keys: readonly string[]): number[] => keys.map((key) => idOf(map, key))

const AGENT_EMAIL = 'agent@portfolio.local'

const AGENT_NAME = 'Prices agent'

const TAGS = ['screener', 'podcast', '13F', 'blog', 'own-analysis'].map((name) => ({
  name,
  kind: 'idea-source',
}))

const ACCOUNTS = [
  { name: 'TradeVille', type: 'broker', institution: 'TradeVille SA', currency: 'RON' },
  {
    name: 'Interactive Brokers',
    type: 'broker',
    institution: 'Interactive Brokers Ireland',
    currency: 'USD',
  },
  { name: 'ING Bank', type: 'bank', institution: 'ING Bank Romania', currency: 'RON' },
  { name: 'Revolut', type: 'bank', institution: 'Revolut Bank UAB', currency: 'EUR' },
  { name: 'Apartment Brasov', type: 'property', currency: 'RON' },
  { name: 'Home Safe', type: 'commodity', currency: 'RON' },
]

const holdingsFor = (accounts: IdMap) => [
  {
    name: 'Apple Inc.',
    account: idOf(accounts, 'Interactive Brokers'),
    kind: 'stock',
    valuation: 'price-feed',
    symbol: 'AAPL',
    quantity: 10,
    unitMultiplier: 1,
    costBasis: { amount: 1850, currency: 'USD' },
  },
  {
    name: 'ASML Holding',
    account: idOf(accounts, 'Interactive Brokers'),
    kind: 'stock',
    valuation: 'price-feed',
    symbol: 'ASML.AS',
    quantity: 5,
    unitMultiplier: 1,
    costBasis: { amount: 3200, currency: 'EUR' },
  },
  {
    name: 'Banca Transilvania',
    account: idOf(accounts, 'TradeVille'),
    kind: 'stock',
    valuation: 'price-feed',
    symbol: 'TLV.RO',
    quantity: 1000,
    unitMultiplier: 1,
    costBasis: { amount: 24_000, currency: 'RON' },
    notes: 'Placeholder quantity — replace with the real TradeVille position.',
  },
  {
    name: 'Cash EUR',
    account: idOf(accounts, 'Revolut'),
    kind: 'cash',
    valuation: 'manual',
    quantity: 1,
    manualValue: { amount: 10_000, currency: 'EUR', asOf: today },
  },
  {
    name: 'Cash RON',
    account: idOf(accounts, 'ING Bank'),
    kind: 'cash',
    valuation: 'manual',
    quantity: 1,
    manualValue: { amount: 20_000, currency: 'RON', asOf: today },
  },
  {
    name: 'Apartment Brasov',
    account: idOf(accounts, 'Apartment Brasov'),
    kind: 'real-estate',
    valuation: 'manual',
    quantity: 1,
    manualValue: { amount: 100_000, currency: 'EUR', asOf: today },
  },
  {
    name: 'Gold 100g',
    account: idOf(accounts, 'Home Safe'),
    kind: 'gold',
    valuation: 'price-feed',
    symbol: 'GC=F',
    quantity: 100,
    unitMultiplier: 0.032_150_7,
    notes: 'Quantity is grams; the GC=F feed quotes USD per troy ounce.',
  },
]

const CHECKLIST_TEMPLATES = STARTER_CHECKLIST_TEMPLATES.map((template) => ({
  name: template.name,
  description: template.description,
  items: template.items.map((item) => ({ key: item.key, label: item.label })),
}))

const QUALITY_COMPOUNDER = 'Quality compounder'

const qualityItems = () => {
  const template = STARTER_CHECKLIST_TEMPLATES.find((entry) => entry.name === QUALITY_COMPOUNDER)

  if (template === undefined) {
    throw new Error(`Seed lookup failed: no starter template named "${QUALITY_COMPOUNDER}".`)
  }

  return template.items
}

const answered = (given: Record<string, string>) => {
  const items = qualityItems()

  for (const key of Object.keys(given)) {
    if (!items.some((item) => item.key === key)) {
      throw new Error(`Seed lookup failed: "${QUALITY_COMPOUNDER}" has no item keyed "${key}".`)
    }
  }

  return items.map((item) => ({
    key: item.key,
    label: item.label,
    checked: given[item.key] !== undefined,
    note: given[item.key] ?? null,
  }))
}

const researchFor = (tags: IdMap, templates: IdMap) => [
  {
    company: 'ASML Holding',
    ticker: 'ASML',
    quoteSymbol: 'ASML.AS',
    status: 'watchlist',
    tags: idsOf(tags, ['own-analysis', 'screener']),
    description:
      'Sole supplier of EUV lithography systems, the bottleneck tool for every leading-edge logic and memory node.',
    thesis: richText([
      'Sample thesis — replace with your own. ASML sells the one tool nobody can build around, into an industry that has to keep shrinking nodes to stay competitive.',
      'The open question is not whether the moat holds but what a fair price for it is, and how much of the capex cycle is already in the multiple.',
    ]),
    bullCase: richText([
      'The EUV and High-NA installed base compounds; service and upgrade revenue keeps growing even through a capex trough.',
    ]),
    bearCase: richText([
      'Customer concentration, export controls on China sales, and a capex cycle that can pause orders for several quarters.',
    ]),
    intrinsicValue: {
      valuePerShare: 720,
      currency: 'EUR',
      method: 'dcf',
      notes: 'Sample figure, placeholder until a real model exists.',
      asOf: today,
    },
    scenarios: [
      {
        name: 'Bear',
        valuePerShare: 480,
        probabilityPct: 25,
        note: 'Export controls bite and the capex cycle pauses orders for two years.',
      },
      {
        name: 'Base',
        valuePerShare: 720,
        probabilityPct: 50,
        note: 'The installed base compounds and service revenue carries the trough.',
      },
      {
        name: 'Bull',
        valuePerShare: 1100,
        probabilityPct: 25,
        note: 'High-NA lands on schedule and every leading-edge fab has to buy it.',
      },
    ],
    expectedReturn: { annualizedPct: 9, horizonYears: 5, notes: 'Sample figure.' },
    checklistTemplate: idOf(templates, QUALITY_COMPOUNDER),
    checklistItems: answered({
      durableMoat: 'Only credible EUV supplier.',
      highRoic: 'Consistently above 25%.',
      balanceSheetStrength: 'Net cash.',
      pricingPower: 'Tool prices have risen every generation.',
    }),
    indicators: { pe: 34, roic: 28, debtToEbitda: 0.4, revenueCagr5y: 18 },
    updates: [{ date: today, note: SEEDED_NOTE }],
  },
  {
    company: 'Banca Transilvania',
    ticker: 'TLV',
    quoteSymbol: 'TLV.RO',
    status: 'owned',
    tags: idsOf(tags, ['blog']),
    description:
      'Largest Romanian bank by assets, retail-led, with a long record of absorbing smaller lenders.',
    thesis: richText([
      'Sample thesis — replace with your own. A domestic champion in an under-banked market, bought at a low multiple of book.',
    ]),
    bearCase: richText([
      'Rate cuts compress net interest margin, and banking-sector taxation in Romania is politically unpredictable.',
    ]),
    intrinsicValue: {
      valuePerShare: 32,
      currency: 'RON',
      method: 'multiples',
      notes: 'Sample figure.',
      asOf: today,
    },
    expectedReturn: { annualizedPct: 12, horizonYears: 5 },
    checklistTemplate: idOf(templates, QUALITY_COMPOUNDER),
    checklistItems: answered({
      highRoic: 'ROE consistently in the high teens.',
      honestAbleManagement: 'Long-tenured team, clean acquisition record.',
    }),
    indicators: { pe: 8, roic: 18 },
    updates: [{ date: today, note: SEEDED_NOTE }],
  },
]

const eventsFor = (holdings: IdMap, research: IdMap) => [
  {
    title: 'Apple Q4 FY2026 earnings',
    date: '2026-10-29T00:00:00.000Z',
    type: 'earnings',
    holding: idOf(holdings, 'Apple Inc.'),
    notes: 'Approximate date — confirm against the investor relations calendar.',
  },
  {
    title: 'ASML thesis checkpoint',
    date: '2026-09-30T00:00:00.000Z',
    type: 'checkpoint',
    research: idOf(research, 'ASML Holding'),
    notes: 'Re-read the thesis and decide whether the watchlist entry becomes a position.',
  },
]

const PRICES = [
  { symbol: 'AAPL', price: 214.5, currency: 'USD', source: 'manual', fetchedAt: today },
  { symbol: 'ASML.AS', price: 682.4, currency: 'EUR', source: 'manual', fetchedAt: today },
  { symbol: 'TLV.RO', price: 27.85, currency: 'RON', source: 'manual', fetchedAt: today },
  { symbol: 'GC=F', price: 2418.3, currency: 'USD', source: 'manual', fetchedAt: today },
]

const FX_RATES = [
  { base: 'EUR', quote: 'USD', rate: 1.09, source: 'manual', fetchedAt: today },
  { base: 'EUR', quote: 'RON', rate: 4.97, source: 'manual', fetchedAt: today },
]

export type { IdMap }
export {
  ACCOUNTS,
  AGENT_EMAIL,
  AGENT_NAME,
  CHECKLIST_TEMPLATES,
  eventsFor,
  FX_RATES,
  holdingsFor,
  PRICES,
  researchFor,
  TAGS,
}
