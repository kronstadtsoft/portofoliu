import {
  CURRENCY_CODES,
  type CurrencyCode,
  DEFAULT_USER_SETTINGS,
  HOLDING_KINDS,
  type HoldingKind,
  type HoldingLifecycle,
  type LedgerUpsideBasis,
  type NetWorthFxRate,
  type NetWorthPrice,
  readLatestMarket,
  type SplitDecisions,
  splitDecisionsOf,
  toHoldingLifecycle,
  VALUATION_SOURCES,
  type ValuationSource,
} from '@portfolio/shared'
import { asFlag, asNumber, asRecord, asText, docsOf, query } from './cms-json'
import { type CmsReader, readAllPages } from './cms-read.server'
import { type SubjectGroups, subjectGroups } from './event-fields'
import type { AccountOption } from './select-options'
import { asAnchoringFlag, asAnchoringThreshold, asTimeZone, asUpsideBasis } from './settings-fields'

const ACCOUNTS_LIMIT = 200

export interface SettingsDoc {
  readonly baseCurrency: CurrencyCode
  readonly priceStaleAfterMinutes: number
  readonly fxStaleAfterHours: number
  readonly manualValueStaleAfterDays: number
  readonly ledgerUpsideBasis: LedgerUpsideBasis
  readonly anchoringStreakThreshold: number
  readonly anchoringFlagEnabled: boolean
  readonly timeZone: string
}

export interface MoneyDoc {
  readonly amount: number
  readonly currency: CurrencyCode | null
}

export interface HoldingDoc {
  readonly id: number
  readonly name: string
  readonly accountId: number | null
  readonly kind: HoldingKind
  readonly valuation: ValuationSource
  readonly lifecycle: HoldingLifecycle
  readonly symbol: string | null
  readonly unitMultiplier: number | null
  readonly quantity: number
  readonly costBasis: MoneyDoc | null
  readonly manualValue: MoneyDoc | null
  readonly manualValueAsOf: string | null
  readonly closedAt: string | null
  readonly createdAt: string | null
  readonly updatedAt: string | null
  readonly splitDecisions: SplitDecisions
}

export interface AccountDoc {
  readonly id: number
  readonly name: string
  readonly institution: string | null
  readonly type: string | null
  readonly currency: CurrencyCode | null
  readonly archived: boolean
}

export interface SnapshotPoint {
  readonly date: string
  readonly totalValue: number
  readonly baseCurrency: CurrencyCode
  readonly unvaluedCount: number | null
  readonly observedAt: string | null
}

function asCurrency(value: unknown): CurrencyCode | null {
  return CURRENCY_CODES.includes(value as CurrencyCode) ? (value as CurrencyCode) : null
}

function asKind(value: unknown): HoldingKind {
  return HOLDING_KINDS.includes(value as HoldingKind) ? (value as HoldingKind) : 'other'
}

function asValuation(value: unknown): ValuationSource {
  return VALUATION_SOURCES.includes(value as ValuationSource)
    ? (value as ValuationSource)
    : 'manual'
}

export function asRelationId(value: unknown): number | null {
  return asNumber(value) ?? asNumber(asRecord(value)?.['id'])
}

function asMoney(value: unknown): MoneyDoc | null {
  const record = asRecord(value)
  const amount = asNumber(record?.['amount'])
  return amount === null ? null : { amount, currency: asCurrency(record?.['currency']) }
}

export async function readTimeZone(cms: CmsReader): Promise<string> {
  return (await getSettings(cms)).timeZone
}

export async function getSettings(cms: CmsReader): Promise<SettingsDoc> {
  const record = asRecord(await cms.read('/api/user-settings/mine'))
  return {
    baseCurrency: asCurrency(record?.['baseCurrency']) ?? DEFAULT_USER_SETTINGS.baseCurrency,
    priceStaleAfterMinutes:
      asNumber(record?.['priceStaleAfterMinutes']) ?? DEFAULT_USER_SETTINGS.priceStaleAfterMinutes,
    fxStaleAfterHours:
      asNumber(record?.['fxStaleAfterHours']) ?? DEFAULT_USER_SETTINGS.fxStaleAfterHours,
    manualValueStaleAfterDays:
      asNumber(record?.['manualValueStaleAfterDays']) ??
      DEFAULT_USER_SETTINGS.manualValueStaleAfterDays,
    ledgerUpsideBasis:
      asUpsideBasis(record?.['ledgerUpsideBasis']) ?? DEFAULT_USER_SETTINGS.ledgerUpsideBasis,
    anchoringStreakThreshold: asAnchoringThreshold(record?.['anchoringStreakThreshold']),
    anchoringFlagEnabled: asAnchoringFlag(record?.['anchoringFlagEnabled']),
    timeZone: asTimeZone(record?.['timeZone']),
  }
}

export function toHolding(record: Record<string, unknown>): HoldingDoc | null {
  const id = asNumber(record['id'])
  if (id === null) {
    return null
  }
  return {
    id,
    name: asText(record['name']) ?? `Holding ${id}`,
    accountId: asRelationId(record['account']),
    kind: asKind(record['kind']),
    valuation: asValuation(record['valuation']),
    lifecycle: toHoldingLifecycle(record['lifecycle']),
    symbol: asText(record['symbol']),
    unitMultiplier: asNumber(record['unitMultiplier']),
    quantity: asNumber(record['quantity']) ?? 0,
    costBasis: asMoney(record['costBasis']),
    manualValue: asMoney(record['manualValue']),
    manualValueAsOf: asText(asRecord(record['manualValue'])?.['asOf']),
    closedAt: asText(record['closedAt']),
    createdAt: asText(record['createdAt']),
    updatedAt: asText(record['updatedAt']),
    splitDecisions: splitDecisionsOf(record['splitDecisions']),
  }
}

export async function listHoldings(cms: CmsReader): Promise<readonly HoldingDoc[]> {
  const { docs } = await readAllPages(cms, '/api/holdings', { depth: '0', sort: 'name,id' })
  return docs.flatMap((doc) => {
    const holding = toHolding(doc)
    return holding === null ? [] : [holding]
  })
}

export async function listAccounts(cms: CmsReader): Promise<readonly AccountDoc[]> {
  const payload = await cms.read(
    `/api/accounts?${query({ depth: '0', limit: String(ACCOUNTS_LIMIT), sort: 'name' })}`,
  )
  return docsOf(payload).flatMap((record) => {
    const id = asNumber(record['id'])
    if (id === null) {
      return []
    }
    return [
      {
        id,
        name: asText(record['name']) ?? `Account ${id}`,
        institution: asText(record['institution']),
        type: asText(record['type']),
        currency: asCurrency(record['currency']),
        archived: asFlag(record['archived']),
      },
    ]
  })
}

const TAGS_LIMIT = 100

/** Every tag the tenant owns, as raw docs — the research and settings pages read them differently. */
export async function listTags(cms: CmsReader): Promise<readonly Record<string, unknown>[]> {
  return docsOf(
    await cms.read(`/api/tags?${query({ depth: '0', limit: String(TAGS_LIMIT), sort: 'name' })}`),
  )
}

export async function eventSubjects(cms: CmsReader): Promise<SubjectGroups> {
  const [holdings, research] = await Promise.all([
    listHoldings(cms),
    readAllPages(cms, '/api/research', {
      depth: '0',
      sort: 'company,id',
      'select[company]': 'true',
    }),
  ])
  const notes = research.docs.flatMap((doc) => {
    const id = asNumber(doc['id'])
    return id === null ? [] : [{ id, company: asText(doc['company']) ?? `Research ${id}` }]
  })
  return subjectGroups(holdings, notes)
}

/** Accounts as a select's options: live ones first, archived ones named as such. */
export function accountOptions(accounts: readonly AccountDoc[]): readonly AccountOption[] {
  return [...accounts]
    .sort((left, right) => Number(left.archived) - Number(right.archived))
    .map((account) => ({
      value: String(account.id),
      label: account.archived ? `${account.name} (archived)` : account.name,
      archived: account.archived,
    }))
}

export interface StockSplit {
  readonly at: string
  /** Shares after the split for each share before it. */
  readonly ratio: number
}

export interface Market {
  readonly prices: ReadonlyMap<string, NetWorthPrice>
  readonly fxRates: readonly NetWorthFxRate[]
  /** The latest split the newest price of a symbol carries, by symbol. */
  readonly splits: ReadonlyMap<string, StockSplit>
}

function toSplit(record: Record<string, unknown>): readonly [string, StockSplit][] {
  const symbol = asText(record['symbol'])
  const at = asText(record['splitAt'])
  const ratio = asNumber(record['splitRatio'])
  return symbol === null || at === null || ratio === null || !(ratio > 0)
    ? []
    : [[symbol, { at, ratio }]]
}

function toPrice(record: Record<string, unknown>): readonly NetWorthPrice[] {
  const symbol = asText(record['symbol'])
  const price = asNumber(record['price'])
  const currency = asCurrency(record['currency'])
  const fetchedAt = asText(record['fetchedAt'])
  const checkedAt = asText(record['checkedAt'])
  if (
    symbol === null ||
    price === null ||
    currency === null ||
    fetchedAt === null ||
    checkedAt === null
  ) {
    return []
  }
  return [{ symbol, price, currency, fetchedAt, checkedAt, source: asText(record['source']) }]
}

function toFxRate(record: Record<string, unknown>): readonly NetWorthFxRate[] {
  const base = asCurrency(record['base'])
  const quote = asCurrency(record['quote'])
  const rate = asNumber(record['rate'])
  const fetchedAt = asText(record['fetchedAt'])
  const checkedAt = asText(record['checkedAt'])
  if (
    base === null ||
    quote === null ||
    rate === null ||
    fetchedAt === null ||
    checkedAt === null
  ) {
    return []
  }
  return [{ base, quote, rate, fetchedAt, checkedAt }]
}

export async function readMarket(
  cms: CmsReader,
  symbols: readonly string[] | 'mine',
): Promise<Market> {
  const rows = await readLatestMarket((path) => cms.read(path), symbols)
  return {
    prices: new Map(rows.prices.flatMap(toPrice).map((price) => [price.symbol, price])),
    fxRates: rows.fxRates.flatMap(toFxRate),
    splits: new Map(rows.prices.flatMap(toSplit)),
  }
}

export async function latestPrices(
  cms: CmsReader,
  symbols: readonly string[],
): Promise<ReadonlyMap<string, NetWorthPrice>> {
  return symbols.length === 0 ? new Map() : (await readMarket(cms, symbols)).prices
}

function toSnapshot(record: Record<string, unknown>): readonly SnapshotPoint[] {
  const date = asText(record['date'])
  const totalValue = asNumber(record['totalValue'])
  if (date === null || totalValue === null) {
    return []
  }
  return [
    {
      date,
      totalValue,
      baseCurrency: asCurrency(record['baseCurrency']) ?? 'EUR',
      unvaluedCount: asNumber(record['unvaluedCount']),
      observedAt: asText(record['updatedAt']),
    },
  ]
}

export async function listSnapshots(
  cms: CmsReader,
  days: number,
): Promise<readonly SnapshotPoint[]> {
  const payload = await cms.read(
    `/api/snapshots?${query({ sort: '-date', depth: '0', limit: String(days) })}`,
  )
  return docsOf(payload).flatMap(toSnapshot).reverse()
}

/** Every daily total from `since` on, oldest first. */
export async function listSnapshotsSince(
  cms: CmsReader,
  since: string,
): Promise<readonly SnapshotPoint[]> {
  const { docs } = await readAllPages(cms, '/api/snapshots', {
    sort: 'date',
    depth: '0',
    'where[date][greater_than_equal]': since,
  })
  return docs.flatMap(toSnapshot)
}
