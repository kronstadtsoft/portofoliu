import {
  type AccountScope,
  addDays,
  type CurrencyCode,
  computeNetWorth,
  currencySeries,
  dailyMovement,
  dayIn,
  distanceFromTargets,
  EVENT_TYPES,
  EXPOSURE_FIELDS,
  type ExpectedIncome,
  type ExposureField,
  effectiveValuation,
  expectedIncome,
  expectedScenarioValue,
  exposureSplit,
  type FiredAlertLine,
  factorsTo,
  gainOnCost,
  groupTotals,
  type HoldingValuation,
  heldOf,
  holdingAlertsPath,
  inScope,
  isIncome,
  isLiabilityKind,
  isPriceAlertRule,
  isTrade,
  type LabelLocale,
  type LedgerTransaction,
  lookThrough,
  type Mover,
  MS_PER_DAY,
  matchesSearch,
  type NetWorthBreakdown,
  type NetWorthPrice,
  namedSplit,
  oldestOf,
  type PortfolioReturn,
  type PriceHistories,
  performanceOf,
  periodChange,
  periodDays,
  portfolioReturnOf,
  receivedIncome,
  researchAlertsPath,
  roundTo,
  SECTOR_LABELS,
  type SummaryPeriod,
  sharesFor,
  shownCompanies,
  unrecordedDividends,
  valueOn,
  withoutAnnounced,
} from '@portfolio/shared'
import type {
  AccountFigures,
  ActivityData,
  AlertBoard,
  AlertObstacle,
  AlertsPageData,
  CalendarData,
  CalendarEventView,
  DashboardData,
  EventDetailView,
  ExposureData,
  FiredAlerts,
  HistoryRange,
  HoldingAlertsData,
  HoldingExposureData,
  HoldingGroupView,
  HoldingRowView,
  HoldingsResponse,
  HoldingTransactionsData,
  MethodologyDoc,
  MethodologyHistory,
  RawHoldingDoc,
  ResearchDetailData,
  ResearchEntry,
  ResearchListData,
  SinceStamp,
  SummaryData,
  ValueRevision,
  WatchedSubject,
} from '@/lib/types'
import {
  type DayTotal,
  DEMO_USER,
  type DemoStore,
  type Exposure,
  PAST_DAYS,
  type StoredAlert,
  type StoredEvent,
  type StoredNote,
} from './sample'

/**
 * What the server answers for a ledger, worked out on the phone for the demo. Net worth, gains and
 * returns come from `@portfolio/shared`, as on the server. The smaller rules, such as the margin of
 * safety and the distance to a buy zone, repeat those in `apps/web/app/lib`, which the app cannot
 * import.
 */

const PERCENT = 100

const PROBABILITY_TOLERANCE = 0.5

const UPCOMING_LIMIT = 10

const WEEK = 7

const TRANSACTIONS_SHOWN = 200

const ACTIVITY_SHOWN = 50

const DIRECT = 'account:direct'

const latestFirst = (entries: readonly LedgerTransaction[]): readonly LedgerTransaction[] =>
  [...entries].sort((left, right) => right.day.localeCompare(left.day) || right.id - left.id)

const day = (iso: string): string => iso.slice(0, 10)

const sinceOf = (at: string | null): SinceStamp | null =>
  at === null ? null : { at, stamp: day(at), day: day(at) }

export function valued({ holdings, prices, fxRates, settings }: DemoStore, asOf: Date) {
  return computeNetWorth({
    baseCurrency: settings.baseCurrency,
    holdings: holdings.map((holding) => ({
      ...holding,
      manualValue:
        holding.manualValue === null || holding.manualValue.currency === null
          ? null
          : {
              amount: holding.manualValue.amount,
              currency: holding.manualValue.currency,
              asOf: holding.manualValueAsOf,
            },
    })),
    prices: [...prices.values()],
    fxRates,
    thresholds: settings,
    asOf,
  })
}

const confirmedAt = (entry: HoldingValuation, holding: RawHoldingDoc | undefined): string | null =>
  oldestOf([
    entry.issues.includes('stale-price') ? entry.priceCheckedAt : null,
    entry.issues.includes('stale-fx') ? (entry.fxBasis?.checkedAt ?? null) : null,
    entry.issues.includes('stale-manual-value') ? (holding?.manualValueAsOf ?? null) : null,
  ])

function daysIn(range: HistoryRange, past: readonly DayTotal[], now: Date): readonly DayTotal[] {
  if (range === 'all') {
    return past
  }
  const from =
    range === 'ytd'
      ? `${now.getUTCFullYear()}-01-01`
      : day(new Date(now.getTime() - (range === '30d' ? 29 : 364) * MS_PER_DAY).toISOString())
  return past.filter(({ date }) => date >= from)
}

const NO_SPLITS = { splitDecisions: {}, splitRatios: {} }

export const dividendsOf = (store: DemoStore, now: Date) =>
  unrecordedDividends(
    store.holdings.map((holding) => ({
      ...holding,
      ...NO_SPLITS,
      createdAt: null,
      dividendSkipped: store.skipped.get(holding.id) ?? null,
    })),
    store.transactions,
    { dividends: store.dividends, splits: new Map() },
    dayIn(now, store.settings.timeZone),
  )

/** The few countries of the sample, since the engine of the app cannot name them. */
const COUNTRIES: Record<LabelLocale, Readonly<Record<string, string>>> = {
  en: {
    CA: 'Canada',
    CH: 'Switzerland',
    DE: 'Germany',
    FR: 'France',
    GB: 'United Kingdom',
    JP: 'Japan',
    RO: 'Romania',
    US: 'United States',
  },
  ro: {
    CA: 'Canada',
    CH: 'Elveția',
    DE: 'Germania',
    FR: 'Franța',
    GB: 'Regatul Unit',
    JP: 'Japonia',
    RO: 'România',
    US: 'Statele Unite ale Americii',
  },
}

const labelsOf = (field: ExposureField, locale: LabelLocale): Readonly<Record<string, string>> =>
  field === 'sectors' ? SECTOR_LABELS[locale] : COUNTRIES[locale]

const NOTHING_WRITTEN: Exposure = { sectors: null, countries: null }

const exposedOf = ({ holdings, exposure }: DemoStore) =>
  holdings.map((holding) => ({ ...holding, ...(exposure.get(holding.id) ?? NOTHING_WRITTEN) }))

export function exposureOf(store: DemoStore, locale: LabelLocale, now: Date): ExposureData {
  const { baseCurrency, holdings } = valued(store, now)
  const values = new Map(holdings.map(({ holdingId, value }) => [holdingId, value]))
  const all = exposedOf(store)
  const split = namedSplit(
    exposureSplit(all, values),
    (field, key) => labelsOf(field, locale)[key] ?? key,
  )
  const names = new Map(all.map(({ id, name }) => [id, name]))
  return {
    ...split,
    currency: baseCurrency,
    look: shownCompanies(lookThrough(all, values, store.contents), names),
  }
}

export function holdingExposureOf(
  store: DemoStore,
  { id, name, kind, updatedAt }: RawHoldingDoc,
  locale: LabelLocale,
): HoldingExposureData {
  const all = exposedOf(store)
  const own = all.find((holding) => holding.id === id)
  const isStock = kind === 'stock'
  return {
    id,
    name,
    isStock,
    kept: 0,
    updatedAt,
    written: EXPOSURE_FIELDS.map((field) => {
      const shares = own === undefined ? null : sharesFor(field, own, all)
      const labels = labelsOf(field, locale)
      const rows = Object.entries(shares ?? {}).sort(([, one], [, other]) => other - one)
      return {
        field,
        text: isStock
          ? (rows[0]?.[0] ?? '')
          : rows.map(([key, share]) => `${labels[key] ?? key} ${share}`).join('\n'),
        borrowed: own?.[field] === null && shares !== null,
        options: isStock
          ? Object.entries(labels).map(([value, label]) => ({ value, label, also: [] }))
          : null,
      }
    }),
  }
}

export function dashboardOf(
  store: DemoStore,
  past: readonly DayTotal[],
  range: HistoryRange,
  now: Date,
): DashboardData {
  const { settings, accounts, inbox } = store
  const breakdown = valued(store, now)
  const byId = new Map(store.holdings.map((holding) => [holding.id, holding]))
  const names = new Map(accounts.map((account) => [account.id, account.name]))
  const confirmed = breakdown.holdings.map((entry) => confirmedAt(entry, byId.get(entry.holdingId)))
  const yesterday = past.at(-1)
  const { movement, reason } = dailyMovement(
    breakdown,
    yesterday === undefined
      ? null
      : {
          coverage: null,
          date: yesterday.date,
          totalValue: yesterday.value,
          observedAt: yesterday.date,
        },
  )
  const points = daysIn(range, past, now)
  const [first] = points
  const last = points.at(-1)

  return {
    user: DEMO_USER,
    range,
    timeZone: settings.timeZone,
    baseCurrency: breakdown.baseCurrency,
    asOf: breakdown.asOf,
    staleSince: sinceOf(oldestOf(confirmed)),
    netWorth: breakdown.netWorth,
    grossAssets: breakdown.grossAssets,
    totalLiabilities: breakdown.totalLiabilities,
    valuedCount: breakdown.valuedCount,
    unvaluedCount: breakdown.unvaluedCount,
    staleCount: breakdown.staleCount,
    dayChangePct: movement?.changePct ?? null,
    dayChangeNote: '',
    dayChangeSince: movement?.since ?? null,
    dayChangeGap: reason,
    byKind: breakdown.byKind,
    targets: settings.targets ? distanceFromTargets(breakdown.byKind, settings.targets) : null,
    history: {
      points,
      days: points.length,
      missing: 0,
      incomplete: 0,
      excluded: 0,
      trimmed: 0,
      changePct:
        first === undefined || last === undefined || first === last || first.value === 0
          ? null
          : ((last.value - first.value) / Math.abs(first.value)) * PERCENT,
    },
    inbox: { rows: inbox, more: 0, unavailable: false },
    holdings: breakdown.holdings.map((entry, index) => ({
      ...entry,
      accountName:
        (entry.accountId === null ? null : names.get(entry.accountId)) ?? 'Held directly',
      staleSince: sinceOf(confirmed[index] ?? null),
    })),
    accounts,
    dividendCount: dividendsOf(store, now).length,
  }
}

function rowOf(
  store: DemoStore,
  holding: RawHoldingDoc,
  { baseCurrency, holdings }: NetWorthBreakdown,
) {
  const valuation = holdings.find((entry) => entry.holdingId === holding.id)
  const account = store.accounts.find(({ id }) => id === holding.accountId)
  const owed = isLiabilityKind(holding.kind)
  const { costBasis } = holding
  const gain = owed ? null : gainOnCost(costBasis, valuation, baseCurrency)
  const row: HoldingRowView = {
    id: holding.id,
    name: holding.name,
    symbol: holding.symbol,
    currency: valuation?.nativeCurrency ?? holding.manualValue?.currency ?? null,
    quantity: holding.valuation === 'manual' ? null : holding.quantity,
    unitMultiplier: holding.unitMultiplier ?? 1,
    value: valuation?.value ?? null,
    owed,
    cost:
      costBasis === null || costBasis.currency === null
        ? null
        : { amount: costBasis.amount, currency: costBasis.currency },
    gain: gain?.view ?? null,
    staleSince: valuation === undefined ? null : sinceOf(confirmedAt(valuation, holding)),
    flags: [],
    issues: valuation?.issues ?? [],
    kind: holding.kind,
    closedOn: holding.closedAt === null ? null : day(holding.closedAt),
    closedAt: holding.closedAt,
    about: [account?.name, account?.institution, holding.kind].filter(Boolean).join(' '),
    noteId:
      store.notes.find(({ quoteSymbol }) => quoteSymbol !== null && quoteSymbol === holding.symbol)
        ?.id ?? null,
  }
  return { row, account, gain: gain?.base ?? null }
}

type ShapedRow = ReturnType<typeof rowOf>

function groupsOf(rows: readonly ShapedRow[], mode: 'account' | 'category'): HoldingGroupView[] {
  const groups = new Map<string, { title: string; meta: string[]; rows: HoldingRowView[] }>()
  for (const { row, account } of rows) {
    const key =
      mode === 'category'
        ? `kind:${row.kind}`
        : account === undefined
          ? DIRECT
          : `account:${account.id}`
    const group = groups.get(key) ?? {
      title: mode === 'category' ? String(row.kind) : (account?.name ?? 'Held directly'),
      meta: mode === 'account' && account?.institution ? [account.institution] : [],
      rows: [],
    }
    group.rows.push(row)
    groups.set(key, group)
  }
  return [...groups.entries()]
    .map(([key, group]) => ({
      key,
      title: group.title,
      meta: group.meta,
      ...groupTotals(group.rows),
      rows: group.rows.sort(
        (left, right) =>
          Number(left.owed) - Number(right.owed) || (right.value ?? -1) - (left.value ?? -1),
      ),
    }))
    .sort(
      (left, right) =>
        Number(left.key === DIRECT) - Number(right.key === DIRECT) ||
        right.subtotal - left.subtotal,
    )
}

export function holdingsOf(
  store: DemoStore,
  mode: 'account' | 'category',
  now: Date,
): HoldingsResponse {
  const breakdown = valued(store, now)
  const rows = store.holdings.map((holding) => rowOf(store, holding, breakdown))
  const closed = rows.filter(({ row }) => row.closedOn !== null)
  const open = rows.filter(({ row }) => row.closedOn === null)
  const archived = open.filter(({ account }) => account?.archived === true)
  const gains = open.flatMap(({ gain }) => (gain === null ? [] : [gain]))
  const cost = gains.reduce((sum, gain) => sum + gain.cost, 0)
  const amount = gains.reduce((sum, { gain }) => sum + gain, 0)
  return {
    shaped: {
      mode,
      baseCurrency: breakdown.baseCurrency,
      valuedAt: breakdown.asOf,
      total: breakdown.netWorth,
      owned: breakdown.grossAssets,
      gain:
        gains.length === 0
          ? null
          : {
              amount,
              pct: cost > 0 ? (amount / cost) * PERCENT : null,
              covered: gains.length,
              of: open.filter(({ row }) => !row.owed).length,
            },
      groups: groupsOf(
        open.filter(({ account }) => account?.archived !== true),
        mode,
      ),
      archivedGroups: groupsOf(archived, mode),
      archivedCount: archived.length,
      closedGroups: groupsOf(closed, mode),
      closedCount: closed.length,
    },
    dividends: dividendsOf(store, now),
    holdings: store.holdings,
    splits: [],
    accounts: store.accounts,
    baseCurrency: breakdown.baseCurrency,
    timeZone: store.settings.timeZone,
  }
}

const priceFor = (store: DemoStore, symbol: string | null): NetWorthPrice | undefined =>
  symbol === null ? undefined : store.prices.get(symbol)

const quoteOf = (price: NetWorthPrice | undefined) =>
  price === undefined
    ? null
    : {
        price: price.price,
        currency: price.currency,
        fetchedAt: price.fetchedAt,
        checkedAt: price.checkedAt,
        stale: false,
      }

function zoneGap(
  price: NetWorthPrice | undefined,
  { low, high, currency }: StoredNote['buyZone'],
): { readonly inside: boolean; readonly pct: number } | null {
  if (price === undefined || (low === null && high === null) || price.currency !== currency) {
    return null
  }
  const edge =
    low !== null && price.price < low ? low : high !== null && price.price > high ? high : null
  if (edge === null) {
    return { inside: true, pct: 0 }
  }
  return edge <= 0 ? null : { inside: false, pct: ((edge - price.price) / edge) * PERCENT }
}

function worthOf(store: DemoStore, note: StoredNote) {
  const price = priceFor(store, note.quoteSymbol)
  const expected =
    store.settings.ledgerUpsideBasis === 'ev' ? expectedScenarioValue(note.scenarios) : null
  const upside =
    expected === null
      ? { value: note.intrinsicValue.valuePerShare, basis: 'point' as const }
      : { value: expected, basis: 'ev' as const }
  const comparable = price !== undefined && price.currency === note.intrinsicValue.currency
  return {
    price,
    upside,
    comparable,
    margin:
      comparable && upside.value !== null && upside.value > 0
        ? ((upside.value - price.price) / upside.value) * PERCENT
        : null,
    zone: zoneGap(price, note.buyZone),
    score: note.checklistItems.filter((item) => item.checked).length,
  }
}

function entryOf(store: DemoStore, note: StoredNote): ResearchEntry {
  const { price, upside, margin, zone, score } = worthOf(store, note)
  return {
    id: note.id,
    company: note.company,
    ticker: note.ticker,
    quoteSymbol: note.quoteSymbol,
    status: note.status,
    tags: note.tags,
    score,
    scoreTotal: note.checklistItems.length,
    expectedReturn: note.expectedReturn.annualizedPct,
    lastPrice: quoteOf(price),
    margin,
    marginBasis: upside.basis,
    zone,
  }
}

const SORTED_BY: Record<string, (entry: ResearchEntry) => number | null> = {
  margin: (entry) => entry.margin,
  zone: (entry) => entry.zone?.pct ?? null,
  return: (entry) => entry.expectedReturn,
  score: (entry) => (entry.scoreTotal === 0 ? null : entry.score / entry.scoreTotal),
}

/** Notes with nothing to sort by come last in either direction, then by name. */
function compareBy(sort: string): (left: ResearchEntry, right: ResearchEntry) => number {
  const direction = sort.startsWith('-') ? -1 : 1
  const read = SORTED_BY[sort.replace(/^-/, '')]
  return (left, right) => {
    const byName = left.company.localeCompare(right.company)
    if (read === undefined) {
      return byName * direction
    }
    const [a, b] = [read(left), read(right)]
    if (a === null || b === null) {
      return Number(a === null) - Number(b === null) || byName
    }
    return (a - b) * direction || byName
  }
}

export function researchListOf(store: DemoStore, params: URLSearchParams): ResearchListData {
  const status = params.get('status') ?? ''
  const search = params.get('q') ?? ''
  return {
    entries: store.notes
      .map((note) => entryOf(store, note))
      .filter((entry) => status === '' || entry.status === status)
      .filter((entry) => matchesSearch(search, `${entry.company} ${entry.ticker ?? ''}`))
      .sort(compareBy(params.get('sort') ?? '')),
    total: store.notes.length,
    tags: store.notes.flatMap((note) => note.tags),
    timeZone: store.settings.timeZone,
  }
}

function scenariosOf(note: StoredNote, price: number | null): ResearchDetailData['scenarios'] {
  const rows = note.scenarios.map((row, index) => ({
    ...row,
    id: row.id ?? `${index}:${row.name}`,
  }))
  const values = rows.flatMap((row) => (row.valuePerShare === null ? [] : [row.valuePerShare]))
  const probabilitySum = rows
    .filter((row) => row.valuePerShare !== null)
    .reduce((sum, row) => sum + (row.probabilityPct ?? 0), 0)
  const low = Math.min(...values)
  const high = Math.max(...values)
  const known = price !== null && values.length > 0
  return {
    rows,
    expectedValue: expectedScenarioValue(rows),
    probabilitySum,
    probabilityWarning:
      values.length > 0 && Math.abs(probabilitySum - PERCENT) > PROBABILITY_TOLERANCE,
    downsideAtBearPct: known ? ((low - price) / price) * PERCENT : null,
    upsideDownsideRatio:
      known && price > low && price <= high ? (high - price) / (price - low) : null,
    allUpside: known && price <= low,
    allDownside: known && price > high,
  }
}

interface Watched {
  readonly price: NetWorthPrice | undefined
  readonly hasZone: boolean
  readonly zoneCurrency: string | null
}

function obstacleOf(
  alert: StoredAlert,
  { price, hasZone, zoneCurrency }: Watched,
): AlertObstacle | null {
  const zoned = alert.rule === 'enters-buy-zone'
  const written = (zoned ? zoneCurrency : alert.currency) ?? ''
  const quote = price?.currency ?? ''
  if (zoned && !hasZone) {
    return { code: 'no-zone', written, quote }
  }
  const compared = zoned || isPriceAlertRule(alert.rule)
  if (compared && written !== '' && quote !== '' && written !== quote) {
    return { code: zoned ? 'zone-currency' : 'currency', written, quote }
  }
  if (alert.threshold === null || price === undefined || !alert.active) {
    return null
  }
  if (alert.rule === 'crosses-below' && price.price < alert.threshold) {
    return { code: 'already-below', written, quote }
  }
  return alert.rule === 'crosses-above' && price.price > alert.threshold
    ? { code: 'already-above', written, quote }
    : null
}

const boardOf = (
  alerts: readonly StoredAlert[],
  watched: Watched,
  unwatched: AlertBoard['unwatched'],
  currency: string,
): AlertBoard => ({
  rows: alerts.map((alert) => ({
    id: alert.id,
    rule: alert.rule,
    threshold: alert.threshold,
    currency: alert.currency,
    cooldownHours: alert.cooldownHours,
    lastFiredAt: alert.lastFiredAt,
    paused: !alert.active,
    obstacle: obstacleOf(alert, watched),
  })),
  hasZone: watched.hasZone,
  unwatched,
  currency: watched.price?.currency ?? currency,
  price: watched.price?.price ?? null,
})

function unwatchedOf(holding: RawHoldingDoc): AlertBoard['unwatched'] {
  if (holding.closedAt !== null) {
    return 'closed'
  }
  return holding.valuation === 'price-feed' && holding.symbol !== null ? null : 'no-feed'
}

export function holdingAlertsOf(store: DemoStore, holding: RawHoldingDoc): HoldingAlertsData {
  const unwatched = unwatchedOf(holding)
  return {
    name: holding.name,
    alerts: boardOf(
      store.alerts.filter((alert) => alert.holding === holding.id),
      {
        price: unwatched === null ? priceFor(store, holding.symbol) : undefined,
        hasZone: false,
        zoneCurrency: null,
      },
      unwatched,
      holding.costBasis?.currency ?? store.settings.baseCurrency,
    ),
    timeZone: store.settings.timeZone,
  }
}

const firedOf = (rows: readonly FiredAlertLine[]): FiredAlerts => ({
  rows,
  more: 0,
  unavailable: false,
})

export function alertsOf(store: DemoStore): AlertsPageData {
  const { inbox, cleared, settings } = store
  const holdings = store.holdings.map((holding): WatchedSubject => {
    const { unwatched, rows } = holdingAlertsOf(store, holding).alerts
    return {
      key: `holding-${holding.id}`,
      name: holding.name,
      to: holdingAlertsPath(holding.id),
      unwatched,
      zoneStale: false,
      rows,
    }
  })
  const notes = store.notes.map((note): WatchedSubject => {
    const { unwatched, rows } = noteAlertsOf(store, note)
    return {
      key: `research-${note.id}`,
      name: note.company,
      to: researchAlertsPath(note.id),
      unwatched,
      zoneStale: zoneSet(note) && zoneStale(note),
      rows,
    }
  })
  return {
    inbox: firedOf(inbox),
    cleared: firedOf(cleared.slice(0, CLEARED_SHOWN)),
    watched: [...holdings, ...notes]
      .filter(({ rows }) => rows.length > 0)
      .sort((left, right) => left.name.localeCompare(right.name)),
    driftPoints: settings.targets ? (settings.driftPoints ?? null) : null,
    timeZone: settings.timeZone,
  }
}

/** As many cleared alerts as the server sends. */
const CLEARED_SHOWN = 20

const zoneSet = ({ buyZone }: StoredNote): boolean => buyZone.low !== null || buyZone.high !== null

/** True when the valuation is no longer the one that the zone was written for. */
function zoneStale(note: StoredNote): boolean {
  const worth = effectiveValuation({ ...note })
  return worth?.value !== note.zoneStamp?.value || worth?.basis !== note.zoneStamp?.basis
}

const noteAlertsOf = (store: DemoStore, note: StoredNote): AlertBoard =>
  boardOf(
    store.alerts.filter((alert) => alert.research === note.id),
    {
      price: priceFor(store, note.quoteSymbol),
      hasZone: zoneSet(note),
      zoneCurrency: note.buyZone.currency,
    },
    note.quoteSymbol === null ? 'no-symbol' : null,
    note.intrinsicValue.currency ?? store.settings.baseCurrency,
  )

/** The value per share of a note as one line of its timeline. */
export function revisionOf(note: StoredNote): ValueRevision | null {
  const worth = effectiveValuation({ ...note })
  return worth === null
    ? null
    : { ...worth, date: note.intrinsicValue.asOf ?? note.updatedAt, reason: note.revisionReason }
}

/** The documents as they are now, the one changed last first. */
export function methodologyOf(store: DemoStore): readonly MethodologyDoc[] {
  const latest = new Map(store.methodology.map((version) => [version.parent, version]))
  return [...latest.values()]
    .sort((left, right) => right.savedAt.localeCompare(left.savedAt))
    .map(({ parent, title, status, body, savedAt }) => ({
      id: parent,
      title,
      status,
      body,
      updatedAt: savedAt,
    }))
}

export const methodologyHistoryOf = (
  store: DemoStore,
  document: MethodologyDoc,
): MethodologyHistory => ({
  document,
  versions: store.methodology.filter(({ parent }) => parent === document.id).reverse(),
  timeZone: store.settings.timeZone,
})

export function researchDetailOf(
  store: DemoStore,
  note: StoredNote,
  now: Date,
): ResearchDetailData {
  const { price, upside, comparable, margin, zone, score } = worthOf(store, note)
  const { buyZone, intrinsicValue } = note
  const present = revisionOf(note)
  return {
    id: String(note.id),
    company: note.company,
    ticker: note.ticker,
    quoteSymbol: note.quoteSymbol,
    status: note.status,
    tags: note.tags,
    description: note.description,
    thesis: note.thesis,
    bullCase: note.bullCase,
    bearCase: note.bearCase,
    updatedAt: note.updatedAt,
    rawMethod: null,
    timeline: {
      revisions: [...note.earlierValues, ...(present === null ? [] : [present])],
      currency: intrinsicValue.currency ?? '',
      otherCurrency: note.otherCurrency,
      streak: 0,
      flagged: false,
      truncated: false,
    },
    valuation: { ...intrinsicValue, methodLabel: null, notes: null },
    quote: quoteOf(price),
    comparable,
    scenarios: scenariosOf(note, comparable ? (price?.price ?? null) : null),
    buyZone: zoneSet(note)
      ? {
          ...buyZone,
          rationaleNote: buyZone.rationaleNote ?? null,
          stale: zoneStale(note),
        }
      : null,
    zoneGap: zone,
    upside,
    margin,
    expectedReturn: note.expectedReturn,
    checklist: note.checklistItems,
    checklistScore: { met: score, total: note.checklistItems.length },
    checklistTemplate: null,
    indicators: note.indicators,
    updates: [...note.updates].sort((left, right) =>
      (right.date ?? '').localeCompare(left.date ?? ''),
    ),
    artifacts: store.artifacts
      .filter((artifact) => artifact.research === note.id)
      .map(({ id, type, year, filename, notes, bytes }) => ({
        id,
        type,
        year,
        filename,
        filesize: bytes.length,
        notes,
      })),
    alerts: noteAlertsOf(store, note),
    today: dayIn(now, store.settings.timeZone),
    timeZone: store.settings.timeZone,
  }
}

const monthOf = (year: number, month: number): string =>
  new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7)

function relatedOf(store: DemoStore, event: StoredEvent): CalendarEventView['related'] {
  const holding = store.holdings.find(({ id }) => id === event.holding)
  if (holding !== undefined) {
    return { to: '/holdings', label: holding.name }
  }
  const note = store.notes.find(({ id }) => id === event.research)
  return note === undefined ? null : { to: `/research/${note.id}`, label: note.company }
}

export function calendarOf(store: DemoStore, params: URLSearchParams, now: Date): CalendarData {
  const today = dayIn(now, store.settings.timeZone)
  const asked =
    /^(\d{4})-(\d{2})$/.exec(params.get('month') ?? '') ?? /^(\d{4})-(\d{2})/.exec(today)
  const year = Number(asked?.[1])
  const month = Number(asked?.[2]) - 1
  const type = EVENT_TYPES.find((known) => known === params.get('type')) ?? null
  const viewOf = (event: StoredEvent): CalendarEventView => ({
    id: event.id,
    title: event.title,
    type: event.type,
    done: event.done,
    iso: event.date,
    date: event.date,
    notes: event.notes,
    repeats: event.repeats ?? null,
    related: relatedOf(store, event),
  })
  const events = store.events
    .filter((event) => type === null || event.type === type)
    .sort((left, right) => left.date.localeCompare(right.date))
    .map(viewOf)
  const key = monthOf(year, month)
  const offset = (new Date(Date.UTC(year, month, 1)).getUTCDay() + WEEK - 1) % WEEK
  const length = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return {
    type,
    month: key,
    monthLabel: key,
    previousMonth: monthOf(year, month - 1),
    nextMonth: monthOf(year, month + 1),
    thisMonth: today.slice(0, 7),
    monthCount: events.filter(({ iso }) => iso?.startsWith(key)).length,
    totalCount: store.events.length,
    days: Array.from({ length: Math.ceil((offset + length) / WEEK) * WEEK }, (_, index) => {
      const iso = day(new Date(Date.UTC(year, month, index + 1 - offset)).toISOString())
      return {
        iso,
        label: String(Number(iso.slice(8))),
        inMonth: iso.startsWith(key),
        isToday: iso === today,
        events: events.filter((event) => event.iso === iso),
      }
    }),
    upcoming: events.filter(({ iso }) => (iso ?? '') >= today).slice(0, UPCOMING_LIMIT),
    reminders: events.filter(({ iso, done }) => !done && (iso ?? '') >= today),
    // Only in the view the phone opens with, as on the server.
    ...(params.has('month') || params.has('type')
      ? {}
      : { expected: expectedDividendsOf(store, now) }),
    subjects: {
      holdings: store.holdings
        .filter(({ closedAt }) => closedAt === null)
        .map(({ id, name }) => ({ value: `holding:${id}`, label: name })),
      research: store.notes.map(({ id, company }) => ({
        value: `research:${id}`,
        label: company,
      })),
    },
    timeZone: store.settings.timeZone,
  }
}

export const eventOf = ({
  holding,
  research,
  follows: _,
  ...event
}: StoredEvent): EventDetailView => ({
  ...event,
  holdingId: holding,
  researchId: research,
})

export function transactionsOf(
  store: DemoStore,
  holding: RawHoldingDoc,
  now: Date,
  wanted: string | null = null,
): HoldingTransactionsData {
  const breakdown = valued(store, now)
  const today = dayIn(now, store.settings.timeZone)
  const entries = latestFirst(
    store.transactions.filter(({ holdingId }) => holdingId === holding.id),
  )
  const native = breakdown.holdings.find(
    ({ holdingId }) => holdingId === holding.id,
  )?.nativeCurrency
  const held = heldOf(
    { ...holding, ...NO_SPLITS, createdAt: null },
    { breakdown, fxRates: store.fxRates, splits: new Map() },
    entries,
  )
  return {
    name: holding.name,
    currency:
      holding.costBasis?.currency ??
      holding.manualValue?.currency ??
      native ??
      breakdown.baseCurrency,
    byHand: holding.valuation === 'manual',
    value: holding.manualValue,
    updatedAt: holding.updatedAt,
    dividends: dividendsOf(store, now).filter(({ holdingId }) => holdingId === holding.id),
    today,
    read: performanceOf(entries, held, today, (from, to) => factorsTo(store.fxRates, to)(from)),
    entries: entries.filter(
      (entry, index) => index < TRANSACTIONS_SHOWN || String(entry.id) === wanted,
    ),
    count: entries.length,
  }
}

/**
 * Invented daily prices: from the price of each trade to the next one and then to today, with small
 * waves in between, so that they agree with everything else the demo shows.
 */
function demoCloses(store: DemoStore, today: string): PriceHistories {
  const factorTo = (currency: CurrencyCode) => factorsTo(store.fxRates, currency)
  return new Map(
    store.holdings.flatMap(({ id, symbol, unitMultiplier }) => {
      const quote = symbol === null ? undefined : store.prices.get(symbol)
      if (symbol === null || quote === undefined) {
        return []
      }
      const known = new Map<string, number>()
      for (const entry of store.transactions) {
        const factor = factorTo(quote.currency)(entry.currency)
        if (entry.holdingId === id && isTrade(entry.type) && entry.quantity && factor !== null) {
          const units = entry.quantity * (unitMultiplier ?? 1)
          known.set(entry.day, (entry.amount * factor) / units)
        }
      }
      known.set(today, quote.price)
      const anchors = [...known].sort(([a], [b]) => a.localeCompare(b))
      const days: Record<string, number> = {}
      for (const [index, [from, start]] of anchors.entries()) {
        const [until, end] = anchors[index + 1] ?? [from, start]
        const length = (Date.parse(until) - Date.parse(from)) / MS_PER_DAY
        for (let passed = 0; passed < length; passed += 1) {
          const way = passed / length
          const wave = Math.sin(passed / 9) * 0.02 + Math.sin(passed / 31) * 0.03
          const at = new Date(Date.parse(from) + passed * MS_PER_DAY).toISOString().slice(0, 10)
          days[at] = (start + (end - start) * way) * (1 + wave * Math.sin(Math.PI * way))
        }
      }
      return [[symbol, { currency: quote.currency, days: { ...days, [today]: quote.price } }]]
    }),
  )
}

function expectedOf(store: DemoStore, now: Date): ExpectedIncome | null {
  return expectedIncome(
    store.holdings.map((holding) => ({ ...holding, ...NO_SPLITS, createdAt: null })),
    store.transactions,
    { breakdown: valued(store, now), fxRates: store.fxRates, splits: new Map() },
    store.payouts,
    dayIn(now, store.settings.timeZone),
  )
}

/** The expected dividends that the calendar lists, as the website works them out. */
function expectedDividendsOf(store: DemoStore, now: Date): CalendarData['expected'] {
  const expected = expectedOf(store, now)
  const today = dayIn(now, store.settings.timeZone)
  const announced = store.events.flatMap(({ type, holding, date }) =>
    type === 'ex-dividend' && holding !== null && date >= today
      ? [{ holdingId: holding, day: date }]
      : [],
  )
  return (
    expected && { currency: expected.currency, dividends: withoutAnnounced(expected, announced) }
  )
}

export function activityOf(store: DemoStore, all: boolean, now: Date): ActivityData {
  const breakdown = valued(store, now)
  const { baseCurrency } = breakdown
  const today = dayIn(now, store.settings.timeZone)
  const entries = latestFirst(store.transactions)
  return {
    baseCurrency,
    dividends: dividendsOf(store, now),
    entries: all ? entries : entries.slice(0, ACTIVITY_SHOWN),
    count: entries.length,
    names: store.holdings.map(({ id, name }) => [id, name]),
    symbols: store.holdings.flatMap(({ id, symbol }) => (symbol === null ? [] : [[id, symbol]])),
    income: receivedIncome(entries, factorsTo(store.fxRates, baseCurrency), today),
    expected: expectedOf(store, now),
  }
}

/** The part of the ledger that is in one account, or all of it. */
export function storeIn(store: DemoStore, scope: AccountScope | null): DemoStore {
  const holdings = store.holdings.filter((holding) => inScope(holding, scope))
  const ids = new Set(holdings.map(({ id }) => id))
  return {
    ...store,
    holdings,
    transactions: store.transactions.filter(({ holdingId }) => ids.has(holdingId)),
  }
}

export function accountOf(store: DemoStore, scope: AccountScope, now: Date): AccountFigures {
  const part = storeIn(store, scope)
  const { shaped, timeZone } = holdingsOf(part, 'category', now)
  const groups = [...shaped.groups, ...shaped.archivedGroups]
  const { whole, leftOut } = wholeReturnOf(part, now)
  return {
    account: store.accounts.find(({ id }) => id === scope) ?? null,
    baseCurrency: shaped.baseCurrency,
    timeZone,
    worth: groupTotals(groups.flatMap(({ rows }) => rows)),
    owned: valued(store, now).grossAssets,
    gain: shaped.gain,
    whole,
    leftOut: leftOut.length,
    groups,
    closedGroups: shaped.closedGroups,
  }
}

/** The demo has no history of rates, so each trade counts at the rate of today. */
export function wholeReturnOf(store: DemoStore, now: Date, overTime = false): PortfolioReturn {
  const breakdown = valued(store, now)
  const days = store.transactions.map((entry) => entry.day)
  const currencies = new Set([
    breakdown.baseCurrency,
    ...store.transactions.map(({ currency }) => currency),
  ])
  const today = dayIn(now, store.settings.timeZone)
  const prices = overTime ? demoCloses(store, today) : null
  for (const { days: priced, currency } of prices?.values() ?? []) {
    days.push(...Object.keys(priced))
    currencies.add(currency)
  }
  const rows = [...currencies].map((currency) => {
    const perEuro = factorsTo(store.fxRates, currency)('EUR')
    return {
      series: currencySeries(currency),
      days: Object.fromEntries(days.map((at) => [at, perEuro])),
    }
  })
  return portfolioReturnOf(
    store.holdings.map((holding) => ({
      ...holding,
      ...NO_SPLITS,
      createdAt: null,
    })),
    store.transactions,
    { breakdown, fxRates: store.fxRates, splits: new Map() },
    { rows, today, prices },
  )
}

/** The sample as it stood at the end of a day, by the trades since and the invented prices. */
function sampleOn(sample: DemoStore, closes: PriceHistories, end: string): DemoStore {
  const since = (id: number): number =>
    sample.transactions.reduce(
      (units, { holdingId, type, day: on, quantity, changesHolding }) =>
        holdingId === id && isTrade(type) && changesHolding && on > end
          ? units + (type === 'buy' ? 1 : -1) * (quantity ?? 0)
          : units,
      0,
    )
  return {
    ...sample,
    holdings: sample.holdings.map((holding) => ({
      ...holding,
      quantity: Math.max(0, holding.quantity - since(holding.id)),
    })),
    prices: new Map(
      [...sample.prices].map(([symbol, quote]) => [
        symbol,
        {
          ...quote,
          price: valueOn(closes.get(symbol)?.days ?? {}, end) ?? quote.price,
        },
      ]),
    ),
  }
}

/** The totals of the sample before today, from the same prices as everything else it shows. */
export function pastDays(sample: DemoStore, now: Date): DayTotal[] {
  const today = dayIn(now, sample.settings.timeZone)
  const closes = demoCloses(sample, today)
  return Array.from({ length: PAST_DAYS }, (_, index) => {
    const date = addDays(today, index - PAST_DAYS)
    return {
      date: `${date}T00:00:00.000Z`,
      value: roundTo(valued(sampleOn(sample, closes, date), now).netWorth, 2),
    }
  })
}

const SUMMED_UP = 5

const someOf = <Row>(rows: readonly Row[]) => ({
  rows: rows.slice(0, SUMMED_UP),
  more: Math.max(0, rows.length - SUMMED_UP),
})

/** `sample` is the ledger as the demo opened, which every day before today still shows. */
export function summaryOf(
  store: DemoStore,
  sample: DemoStore,
  period: SummaryPeriod,
  now: Date,
): SummaryData {
  const today = dayIn(now, store.settings.timeZone)
  const days = periodDays(period, today)
  const before = { ...sample, settings: store.settings }
  const closes = demoCloses(before, today)
  const change = periodChange(
    valued(sampleOn(before, closes, days.after), now),
    valued(days.current ? store : sampleOn(before, closes, days.until), now),
    days,
    { holdings: store.holdings.map((row) => ({ ...row, ...NO_SPLITS })), splits: new Map() },
  )
  const within = (on: string): boolean => on > days.after && on <= days.until
  const happened = (at: string | null): boolean =>
    at !== null && within(dayIn(new Date(at), store.settings.timeZone))
  const entries = store.transactions.filter((entry) => within(entry.day))
  const factorOf = factorsTo(store.fxRates, store.settings.baseCurrency)
  const sum = (counts: (entry: LedgerTransaction) => boolean): number =>
    entries
      .filter(counts)
      .reduce((total, { amount, currency }) => total + amount * (factorOf(currency) ?? 0), 0)
  const ahead = addDays(today, period === '30d' ? 30 : 7)
  const held = (movers: readonly Mover[]) =>
    movers.map((mover) => ({
      ...mover,
      exists: store.holdings.some(({ id }) => String(id) === String(mover.holdingId)),
    }))
  return {
    period,
    empty: store.holdings.length === 0,
    currency: store.settings.baseCurrency,
    timeZone: store.settings.timeZone,
    first: addDays(days.after, 1),
    last: days.until,
    change:
      change === null
        ? 'no-start'
        : {
            ...change,
            up: held(change.up),
            down: held(change.down),
            since: days.after,
            until: days.until,
          },
    recorded: {
      bought: entries.filter(({ type }) => type === 'buy').length,
      sold: entries.filter(({ type }) => type === 'sell').length,
      income: sum(({ type }) => isIncome(type)),
      fees: sum(({ type }) => type === 'fee'),
      unconverted: 0,
    },
    alerts: someOf(store.inbox.filter(({ firedAt }) => happened(firedAt))),
    notes: someOf(store.notes.filter(({ updatedAt }) => happened(updatedAt))),
    events: days.current
      ? someOf(
          store.events
            .map((event) => ({ ...event, iso: event.date.slice(0, 10) }))
            .flatMap(({ id, title, iso, done }) =>
              !done && iso >= today && iso <= ahead ? [{ id, title, iso }] : [],
            )
            .sort((left, right) => left.iso.localeCompare(right.iso)),
        )
      : null,
    eventsUntil: days.current ? ahead : null,
  }
}
