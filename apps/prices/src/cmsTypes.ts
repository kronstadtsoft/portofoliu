import {
  type AllocationTargets,
  asArray,
  asFiniteNumber,
  asRecord,
  type CurrencyCode,
  canonicalTimeZone,
  DEFAULT_USER_SETTINGS,
  type FxSource,
  type HoldingKind,
  type HoldingLifecycle,
  isDriftPoints,
  isLabelLocale,
  isSummaryEmail,
  type LabelLocale,
  type PriceSource,
  readTargets,
  type SplitDecisions,
  type SplitRatios,
  type SummaryEmail,
  splitDecisionsOf,
  splitRatiosOf,
  toCurrencyCode,
  toHoldingLifecycle,
  type ValuationSource,
} from '@portfolio/shared'

interface CmsMoney {
  readonly amount: number | null
  readonly currency: CurrencyCode | null
  readonly asOf: string | null
}

interface HoldingDoc {
  readonly id: number
  readonly name: string
  readonly account: number | null
  readonly kind: HoldingKind
  readonly valuation: ValuationSource
  readonly lifecycle: HoldingLifecycle
  readonly symbol: string | null
  readonly unitMultiplier: number | null
  readonly quantity: number
  readonly manualValue: CmsMoney | null
  readonly closedAt: string | null
  readonly createdAt: string | null
  readonly splitDecisions: SplitDecisions
  readonly splitRatios: SplitRatios
}

interface BuyZone {
  readonly low: number | null
  readonly high: number | null
  readonly currency: CurrencyCode | null
  readonly stale: boolean
}

interface ResearchDoc {
  readonly id: number
  readonly company: string
  readonly quoteSymbol: string
  readonly buyZone: BuyZone | null
}

interface PriceDoc {
  readonly id: number
  readonly symbol: string
  readonly price: number
  readonly currency: CurrencyCode
  readonly source: PriceSource | null
  readonly fetchedAt: string
  readonly checkedAt: string
  readonly splitAt?: string | null
  readonly splitRatio?: number | null
  readonly dividendDay?: string | null
  readonly dividendAmount?: number | null
}

interface FxRateDoc {
  readonly id: number
  readonly base: CurrencyCode
  readonly quote: CurrencyCode
  readonly rate: number
  readonly source: FxSource | null
  readonly fetchedAt: string
  readonly checkedAt: string
}

interface SnapshotDoc {
  readonly id: number
  readonly date: string
  readonly baseCurrency: CurrencyCode
  readonly totalValue: number
  readonly valuedCount: number | null
  readonly unvaluedCount: number | null
}

interface FetchLogDoc {
  readonly symbol: string
  readonly source: string
  readonly message: string
  readonly at: string
}

interface UserSettingsDoc {
  readonly owner: number
  readonly ownerEmail: string | null
  readonly emailLanguage: LabelLocale
  readonly baseCurrency: CurrencyCode
  readonly priceStaleAfterMinutes: number
  readonly fxStaleAfterHours: number
  readonly manualValueStaleAfterDays: number
  readonly targets: AllocationTargets | null
  /** Null when the member does not want to hear about a drift. */
  readonly driftPoints: number | null
  /** Whether a drift is also sent by email. */
  readonly driftEmail: boolean
  readonly timeZone: string
  /** How often the member wants a summary by email. Null for never. */
  readonly summaryEmail: SummaryEmail | null
}

const asString = (value: unknown): string | null => (typeof value === 'string' ? value : null)

const asNumber = (value: unknown): number => asFiniteNumber(value) ?? 0

const relationId = (value: unknown): number | undefined =>
  asFiniteNumber(value) ?? asFiniteNumber(asRecord(value)?.['id'])

const toMoney = (value: unknown): CmsMoney | null => {
  const record = asRecord(value)

  if (record === undefined) {
    return null
  }

  const amount = asFiniteNumber(record['amount'])

  if (amount === undefined) {
    return null
  }

  return {
    amount,
    currency: asString(record['currency']) as CurrencyCode | null,
    asOf: asString(record['asOf']),
  }
}

const toHolding = (value: unknown): HoldingDoc | null => {
  const record = asRecord(value)
  const id = record === undefined ? undefined : asFiniteNumber(record['id'])

  if (record === undefined || id === undefined) {
    return null
  }

  const trimmedSymbol = asString(record['symbol'])?.trim() ?? ''

  return {
    id,
    name: asString(record['name']) ?? `holding ${id}`,
    account: asFiniteNumber(record['account']) ?? null,
    kind: (asString(record['kind']) ?? 'other') as HoldingKind,
    valuation: (asString(record['valuation']) ?? 'manual') as ValuationSource,
    lifecycle: toHoldingLifecycle(record['lifecycle']),
    symbol: trimmedSymbol === '' ? null : trimmedSymbol,
    unitMultiplier: asFiniteNumber(record['unitMultiplier']) ?? null,
    quantity: asNumber(record['quantity']),
    manualValue: toMoney(record['manualValue']),
    closedAt: asString(record['closedAt']),
    createdAt: asString(record['createdAt']),
    splitDecisions: splitDecisionsOf(record['splitDecisions']),
    splitRatios: splitRatiosOf(record['splitRatios']),
  }
}

const toBuyZone = (value: unknown): BuyZone | null => {
  const record = asRecord(value)
  const low = record === undefined ? undefined : asFiniteNumber(record['low'])
  const high = record === undefined ? undefined : asFiniteNumber(record['high'])

  if (record === undefined || (low === undefined && high === undefined)) {
    return null
  }

  return {
    low: low ?? null,
    high: high ?? null,
    currency: asString(record['currency']) as CurrencyCode | null,
    stale: record['stale'] === true,
  }
}

const toResearch = (value: unknown): ResearchDoc | null => {
  const record = asRecord(value)
  const id = record === undefined ? undefined : asFiniteNumber(record['id'])
  const quoteSymbol = record === undefined ? '' : (asString(record['quoteSymbol']) ?? '').trim()

  if (record === undefined || id === undefined || quoteSymbol === '') {
    return null
  }

  return {
    id,
    company: asString(record['company']) ?? `research ${id}`,
    quoteSymbol,
    buyZone: toBuyZone(record['buyZone']),
  }
}

const asValidTimestamp = (value: unknown): string | null => {
  const raw = asString(value)?.trim() ?? ''

  return raw !== '' && !Number.isNaN(Date.parse(raw)) ? raw : null
}

const toPrice = (value: unknown): PriceDoc | null => {
  const record = asRecord(value)
  const id = record === undefined ? undefined : asFiniteNumber(record['id'])
  const symbol = record === undefined ? '' : (asString(record['symbol']) ?? '').trim()
  const price = record === undefined ? undefined : asFiniteNumber(record['price'])
  const currency =
    record === undefined ? undefined : toCurrencyCode(asString(record['currency']) ?? undefined)
  const fetchedAt = record === undefined ? null : asValidTimestamp(record['fetchedAt'])
  const checkedAt = record === undefined ? null : asValidTimestamp(record['checkedAt'])

  if (
    record === undefined ||
    id === undefined ||
    symbol === '' ||
    price === undefined ||
    !(price > 0) ||
    currency === undefined ||
    fetchedAt === null ||
    checkedAt === null
  ) {
    return null
  }

  const splitAt = asValidTimestamp(record['splitAt'])
  const dividendDay = asValidTimestamp(record['dividendDay'])
  const dividendAmount = asFiniteNumber(record['dividendAmount'])
  const rawSplitRatio = asFiniteNumber(record['splitRatio'])
  const splitRatio = rawSplitRatio !== undefined && rawSplitRatio > 0 ? rawSplitRatio : null

  return {
    id,
    symbol,
    price,
    currency,
    source: asString(record['source']) as PriceSource | null,
    fetchedAt,
    checkedAt,
    ...(splitAt === null ? {} : { splitAt }),
    ...(splitAt === null || splitRatio === null ? {} : { splitRatio }),
    ...(dividendDay === null ? {} : { dividendDay }),
    ...(dividendDay === null || dividendAmount === undefined ? {} : { dividendAmount }),
  }
}

const toFxRate = (value: unknown): FxRateDoc | null => {
  const record = asRecord(value)
  const id = record === undefined ? undefined : asFiniteNumber(record['id'])
  const base =
    record === undefined ? undefined : toCurrencyCode(asString(record['base']) ?? undefined)
  const quote =
    record === undefined ? undefined : toCurrencyCode(asString(record['quote']) ?? undefined)
  const rate = record === undefined ? undefined : asFiniteNumber(record['rate'])
  const fetchedAt = record === undefined ? null : asValidTimestamp(record['fetchedAt'])
  const checkedAt = record === undefined ? null : asValidTimestamp(record['checkedAt'])

  if (
    record === undefined ||
    id === undefined ||
    base === undefined ||
    quote === undefined ||
    rate === undefined ||
    !(rate > 0) ||
    fetchedAt === null ||
    checkedAt === null
  ) {
    return null
  }

  return {
    id,
    base,
    quote,
    rate,
    source: asString(record['source']) as FxSource | null,
    fetchedAt,
    checkedAt,
  }
}

const toSnapshot = (value: unknown): SnapshotDoc | null => {
  const record = asRecord(value)
  const id = record === undefined ? undefined : asFiniteNumber(record['id'])

  if (record === undefined || id === undefined) {
    return null
  }

  return {
    id,
    date: asString(record['date']) ?? '',
    baseCurrency: (asString(record['baseCurrency']) ?? 'EUR') as CurrencyCode,
    totalValue: asNumber(record['totalValue']),
    valuedCount: asFiniteNumber(record['valuedCount']) ?? null,
    unvaluedCount: asFiniteNumber(record['unvaluedCount']) ?? null,
  }
}

const toUserSettings = (value: unknown): UserSettingsDoc | null => {
  const record = asRecord(value)
  const owner = record === undefined ? undefined : relationId(record['owner'])
  const ownerRecord = asRecord(record?.['owner'])

  if (record === undefined || owner === undefined || ownerRecord?.['status'] !== 'active') {
    return null
  }

  return {
    owner,
    ownerEmail: asString(ownerRecord['email']),
    emailLanguage: isLabelLocale(record['emailLanguage']) ? record['emailLanguage'] : 'en',
    baseCurrency: (asString(record['baseCurrency']) ??
      DEFAULT_USER_SETTINGS.baseCurrency) as CurrencyCode,
    priceStaleAfterMinutes:
      asFiniteNumber(record['priceStaleAfterMinutes']) ??
      DEFAULT_USER_SETTINGS.priceStaleAfterMinutes,
    fxStaleAfterHours:
      asFiniteNumber(record['fxStaleAfterHours']) ?? DEFAULT_USER_SETTINGS.fxStaleAfterHours,
    manualValueStaleAfterDays:
      asFiniteNumber(record['manualValueStaleAfterDays']) ??
      DEFAULT_USER_SETTINGS.manualValueStaleAfterDays,
    targets: readTargets(record['allocationTargets']),
    driftPoints: isDriftPoints(record['driftPoints']) ? record['driftPoints'] : null,
    driftEmail: record['driftEmail'] === true,
    timeZone:
      canonicalTimeZone(asString(record['timeZone']) ?? '') ?? DEFAULT_USER_SETTINGS.timeZone,
    summaryEmail: isSummaryEmail(record['summaryEmail']) ? record['summaryEmail'] : null,
  }
}

const toFetchLog = (value: unknown): FetchLogDoc | null => {
  const record = asRecord(value)
  const symbol = asString(record?.['symbol'])
  const at = asString(record?.['at'])

  if (symbol === null || at === null) {
    return null
  }

  return {
    symbol,
    source: asString(record?.['source']) ?? '',
    message: asString(record?.['message']) ?? '',
    at,
  }
}

const firstDoc = (payload: unknown): unknown => asArray(asRecord(payload)?.['docs'])?.[0]

const allDocs = (payload: unknown): readonly unknown[] => asArray(asRecord(payload)?.['docs']) ?? []

const writtenDoc = (payload: unknown): unknown => asRecord(payload)?.['doc'] ?? payload

export type {
  BuyZone,
  FetchLogDoc,
  FxRateDoc,
  HoldingDoc,
  PriceDoc,
  ResearchDoc,
  SnapshotDoc,
  UserSettingsDoc,
}
export {
  allDocs,
  firstDoc,
  relationId,
  toFetchLog,
  toFxRate,
  toHolding,
  toPrice,
  toResearch,
  toSnapshot,
  toUserSettings,
  writtenDoc,
}
