import {
  type AllocationTargets,
  type Coverage,
  CURRENCY_CODES,
  type CurrencyCode,
  coverageOf,
  DEFAULT_USER_SETTINGS,
  type ExposureShares,
  exposureOf,
  type FundContents,
  fundContentsOf,
  HOLDING_KINDS,
  type HoldingKind,
  type HoldingLifecycle,
  isSplitDecisions,
  type LatestMarket,
  type LedgerUpsideBasis,
  type MarketReadOptions,
  type NetWorthPrice,
  parseMarket,
  readLatestMarket,
  readTargets,
  type SplitDecisions,
  type SplitRatios,
  splitDecisionsOf,
  splitRatiosOf,
  toHoldingLifecycle,
  VALUATION_SOURCES,
  type ValuationSource,
} from '@portfolio/shared'
import { t } from '../i18n/text'
import { asFlag, asNumber, asRecord, asRelationId, asText, docsOf, query } from './cms-json'
import { type CmsReader, readAllPages } from './cms-read.server'
import { type SubjectGroups, subjectGroups } from './event-fields'
import { log } from './log.server'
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
  readonly targets: AllocationTargets | null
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
  readonly notes?: string | null
  readonly createdAt: string | null
  readonly updatedAt: string | null
  readonly splitDecisions: SplitDecisions
  readonly splitRatios: SplitRatios
  readonly dividendSkipped: string | null
  readonly sectors: ExposureShares | null
  readonly countries: ExposureShares | null
}

export interface AccountDoc {
  readonly id: number
  readonly name: string
  readonly institution: string | null
  readonly type: string | null
  readonly currency: CurrencyCode | null
  readonly archived: boolean
  readonly updatedAt: string | null
}

export interface SnapshotPoint {
  readonly date: string
  readonly totalValue: number
  readonly baseCurrency: CurrencyCode
  readonly coverage: Coverage | null
  readonly unvaluedCount: number | null
  readonly observedAt: string | null
}

function asCurrency(value: unknown): CurrencyCode | null {
  return CURRENCY_CODES.includes(value as CurrencyCode) ? (value as CurrencyCode) : null
}

export function asKind(value: unknown): HoldingKind {
  return HOLDING_KINDS.includes(value as HoldingKind) ? (value as HoldingKind) : 'other'
}

function asValuation(value: unknown): ValuationSource {
  return VALUATION_SOURCES.includes(value as ValuationSource)
    ? (value as ValuationSource)
    : 'manual'
}

function asMoney(value: unknown): MoneyDoc | null {
  const record = asRecord(value)
  const amount = asNumber(record?.['amount'])
  return amount === null ? null : { amount, currency: asCurrency(record?.['currency']) }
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
    targets: readTargets(record?.['allocationTargets']),
  }
}

export function toHolding(record: Record<string, unknown>): HoldingDoc | null {
  const id = asNumber(record['id'])
  if (id === null) {
    return null
  }
  return {
    id,
    name: asText(record['name']) ?? t('Holding {id}', { id }),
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
    notes: asText(record['notes']),
    createdAt: asText(record['createdAt']),
    updatedAt: asText(record['updatedAt']),
    splitDecisions: splitDecisionsOf(record['splitDecisions']),
    splitRatios: splitRatiosOf(record['splitRatios']),
    dividendSkipped: asText(record['dividendSkipped']),
    sectors: exposureOf('sectors', record['sectors']),
    countries: exposureOf('countries', record['countries']),
  }
}

export async function listHoldings(cms: CmsReader): Promise<readonly HoldingDoc[]> {
  const { docs } = await readAllPages(cms, '/api/holdings', {
    depth: '0',
    sort: 'name,id',
    // As long as the rest of the ledger together, and only the page about companies reads it.
    'select[contents]': 'false',
  })
  return docs.flatMap((doc) => {
    const holding = toHolding(doc)
    return holding === null ? [] : [holding]
  })
}

/** What each fund owns, by the id of the holding, for the funds whose file the member brought. */
export async function listFundContents(
  cms: CmsReader,
  only: Readonly<Record<string, string>> = {},
): Promise<ReadonlyMap<number, FundContents>> {
  const { docs } = await readAllPages(cms, '/api/holdings', {
    depth: '0',
    sort: 'id',
    'where[kind][in]': 'etf,fund',
    'where[contents][exists]': 'true',
    'select[contents]': 'true',
    ...only,
  })
  return new Map(
    docs.flatMap((doc) => {
      const id = asNumber(doc['id'])
      const contents = fundContentsOf(doc['contents'])
      return id === null || contents === null ? [] : [[id, contents] as const]
    }),
  )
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
        name: asText(record['name']) ?? t('Account {id}', { id }),
        institution: asText(record['institution']),
        type: asText(record['type']),
        currency: asCurrency(record['currency']),
        archived: asFlag(record['archived']),
        updatedAt: asText(record['updatedAt']),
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
    return id === null
      ? []
      : [{ id, company: asText(doc['company']) ?? t('Research {id}', { id }) }]
  })
  return subjectGroups(holdings, notes)
}

/**
 * The note to open for each price-feed symbol, the latest edited where several share one. The
 * link is a convenience, so a failed read leaves it out instead of failing the page.
 */
export async function noteIdsBySymbol(cms: CmsReader): Promise<ReadonlyMap<string, number>> {
  const found = new Map<string, number>()
  try {
    const { docs } = await readAllPages(cms, '/api/research', {
      depth: '0',
      sort: 'updatedAt,id',
      'select[quoteSymbol]': 'true',
      'where[quoteSymbol][exists]': 'true',
    })
    for (const doc of docs) {
      const id = asNumber(doc['id'])
      const symbol = asText(doc['quoteSymbol'])
      if (id !== null && symbol !== null) {
        found.set(symbol, id)
      }
    }
  } catch (error) {
    log('warn', 'research notes could not be matched to holdings', { error: String(error) })
  }
  return found
}

export interface HeldPosition {
  readonly id: number
  readonly name: string
  readonly quantity: number | null
  readonly unitMultiplier: number
}

/** The open holdings on a price-feed symbol, for the research note about it. */
export async function holdingsOnSymbol(
  cms: CmsReader,
  symbol: string,
): Promise<readonly HeldPosition[]> {
  try {
    const { docs } = await readAllPages(cms, '/api/holdings', {
      depth: '0',
      sort: 'name,id',
      'where[symbol][equals]': symbol,
      'where[closedAt][exists]': 'false',
    })
    return docs.flatMap((doc) => {
      const holding = toHolding(doc)
      return holding === null
        ? []
        : [
            {
              id: holding.id,
              name: holding.name,
              quantity: holding.valuation === 'manual' ? null : holding.quantity,
              unitMultiplier: holding.unitMultiplier ?? 1,
            },
          ]
    })
  } catch (error) {
    log('warn', 'holdings could not be matched to a research note', { error: String(error) })
    return []
  }
}

/** Accounts as a select's options: live ones first, archived ones named as such. */
export function accountOptions(accounts: readonly AccountDoc[]): readonly AccountOption[] {
  return [...accounts]
    .sort((left, right) => Number(left.archived) - Number(right.archived))
    .map((account) => ({
      value: String(account.id),
      label: account.archived ? t('{name} (archived)', { name: account.name }) : account.name,
      own: true,
      archived: account.archived,
    }))
}

export async function readMarket(
  cms: CmsReader,
  symbols: readonly string[] | 'mine',
  options?: MarketReadOptions,
): Promise<LatestMarket> {
  return parseMarket(await readLatestMarket((path) => cms.read(path), symbols, options))
}

export async function latestPrices(
  cms: CmsReader,
  symbols: readonly string[],
): Promise<ReadonlyMap<string, NetWorthPrice>> {
  return symbols.length === 0
    ? new Map()
    : (await readMarket(cms, symbols, { rates: false })).prices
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
      coverage: coverageOf(record['breakdown']),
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

export interface HoldingVersionRow {
  readonly quantity: number
  readonly splitDecisions: SplitDecisions
}

const HOLDING_VERSIONS_LIMIT = 25

export async function listHoldingVersions(
  cms: CmsReader,
  id: number | string,
): Promise<readonly HoldingVersionRow[] | null> {
  try {
    const payload = await cms.read(
      `/api/holdings/versions?${query({
        depth: '0',
        sort: '-updatedAt',
        limit: String(HOLDING_VERSIONS_LIMIT),
        'where[parent][equals]': String(id),
      })}`,
    )
    const rawDocs = asRecord(payload)?.['docs']
    if (!Array.isArray(rawDocs)) {
      return null
    }
    const rows: HoldingVersionRow[] = []
    for (const entry of rawDocs) {
      const record = asRecord(entry)
      const version = asRecord(record?.['version'])
      const quantity = asNumber(version?.['quantity'])
      if (version === null || quantity === null || !isSplitDecisions(version['splitDecisions'])) {
        return null
      }
      rows.push({ quantity, splitDecisions: splitDecisionsOf(version['splitDecisions']) })
    }
    return rows
  } catch {
    return null
  }
}

const UNVERIFIED_BEFORE_MS = 5000
const UNVERIFIED_AFTER_MS = 60_000

/**
 * Checks whether the CMS logged that `symbol` was saved without verification during an upstream
 * outage within `[savedAt - 5s, savedAt + 60s]`. Never throws: a missing/invalid timestamp or
 * failed log lookup simply reports false so the member's page still loads without false warnings.
 */
export async function wasSymbolUnverified(
  cms: CmsReader,
  symbol: string,
  savedAt: string | null,
): Promise<boolean> {
  const stamp = savedAt === null ? Number.NaN : Date.parse(savedAt)
  if (Number.isNaN(stamp)) {
    return false
  }
  const sinceMs = stamp - UNVERIFIED_BEFORE_MS
  const untilMs = stamp + UNVERIFIED_AFTER_MS
  try {
    const payload = await cms.read(
      `/api/price-fetch-log?${query({
        depth: '0',
        limit: '1',
        sort: '-at',
        'where[symbol][equals]': symbol,
        'where[source][equals]': 'cms',
        'where[ok][equals]': 'false',
        'where[at][greater_than_equal]': new Date(sinceMs).toISOString(),
        'where[at][less_than_equal]': new Date(untilMs).toISOString(),
      })}`,
    )
    return docsOf(payload).some((doc) => {
      const at = asText(doc['at'])
      if (at === null) {
        return false
      }
      const atMs = Date.parse(at)
      return !Number.isNaN(atMs) && atMs >= sinceMs && atMs <= untilMs
    })
  } catch {
    return false
  }
}
