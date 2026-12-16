import {
  asArray,
  asFiniteNumber,
  asRecord,
  type CurrencyCode,
  DEFAULT_USER_SETTINGS,
  type FxSource,
  type HoldingKind,
  type HoldingLifecycle,
  type PriceSource,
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
  readonly baseCurrency: CurrencyCode
  readonly priceStaleAfterMinutes: number
  readonly fxStaleAfterHours: number
  readonly manualValueStaleAfterDays: number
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

  return {
    id,
    name: asString(record['name']) ?? `holding ${id}`,
    account: asFiniteNumber(record['account']) ?? null,
    kind: (asString(record['kind']) ?? 'other') as HoldingKind,
    valuation: (asString(record['valuation']) ?? 'manual') as ValuationSource,
    lifecycle: toHoldingLifecycle(record['lifecycle']),
    symbol: asString(record['symbol']),
    unitMultiplier: asFiniteNumber(record['unitMultiplier']) ?? null,
    quantity: asNumber(record['quantity']),
    manualValue: toMoney(record['manualValue']),
    closedAt: asString(record['closedAt']),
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

const toPrice = (value: unknown): PriceDoc | null => {
  const record = asRecord(value)
  const id = record === undefined ? undefined : asFiniteNumber(record['id'])
  const fetchedAt = record === undefined ? null : asString(record['fetchedAt'])
  const checkedAt = record === undefined ? null : asString(record['checkedAt'])

  if (record === undefined || id === undefined || fetchedAt === null || checkedAt === null) {
    return null
  }

  return {
    id,
    symbol: asString(record['symbol']) ?? '',
    price: asNumber(record['price']),
    currency: (asString(record['currency']) ?? 'EUR') as CurrencyCode,
    source: asString(record['source']) as PriceSource | null,
    fetchedAt,
    checkedAt,
  }
}

const toFxRate = (value: unknown): FxRateDoc | null => {
  const record = asRecord(value)
  const id = record === undefined ? undefined : asFiniteNumber(record['id'])
  const fetchedAt = record === undefined ? null : asString(record['fetchedAt'])
  const checkedAt = record === undefined ? null : asString(record['checkedAt'])

  if (record === undefined || id === undefined || fetchedAt === null || checkedAt === null) {
    return null
  }

  return {
    id,
    base: (asString(record['base']) ?? 'EUR') as CurrencyCode,
    quote: (asString(record['quote']) ?? 'EUR') as CurrencyCode,
    rate: asNumber(record['rate']),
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
