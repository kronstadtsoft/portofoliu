import {
  ACCOUNT_TYPES,
  type AccountType,
  type AllocationTargets,
  CURRENCY_CODES,
  type CurrencyCode,
  canonicalTimeZone,
  DEFAULT_USER_SETTINGS,
  type ExposureShares,
  exposureOf,
  type FundContents,
  fundContentsOf,
  HOLDING_KINDS,
  type HoldingKind,
  type HoldingLifecycle,
  readPages,
  readTargets,
  type SplitDecisions,
  type SplitRatios,
  splitDecisionsOf,
  splitRatiosOf,
  toHoldingLifecycle,
  VALUATION_SOURCES,
  type ValuationSource,
} from '@portfolio/shared'
import type { KeyedCms } from './cms'
import {
  asFlag,
  asIsoDate,
  asNumber,
  asRecord,
  asRelationId,
  asText,
  docsOf,
  query,
  totalOf,
} from './json'
import { pageParams, type Window } from './shape'

const FLAT = '0'

const PAGE_LIMIT = 1000

interface Listed<T> {
  readonly rows: readonly T[]
  readonly total: number
}

interface Money {
  readonly amount: number
  readonly currency: CurrencyCode | null
  readonly asOf: string | null
}

interface SettingsDoc {
  readonly baseCurrency: CurrencyCode
  readonly timeZone: string
  readonly priceStaleAfterMinutes: number
  readonly fxStaleAfterHours: number
  readonly manualValueStaleAfterDays: number
  readonly targets: AllocationTargets | null
}

interface AccountDoc {
  readonly id: number
  readonly name: string
  readonly type: AccountType | null
  readonly institution: string | null
  readonly currency: CurrencyCode | null
  readonly archived: boolean
  readonly notes: string | null
}

interface HoldingDoc {
  readonly id: number
  readonly name: string
  readonly accountId: number | null
  readonly kind: HoldingKind
  readonly valuation: ValuationSource
  readonly lifecycle: HoldingLifecycle
  readonly lifecycleChangedAt: string | null
  readonly symbol: string | null
  readonly unitMultiplier: number | null
  readonly quantity: number
  readonly costBasis: Money | null
  readonly manualValue: Money | null
  readonly closedAt: string | null
  readonly notes: string | null
  readonly createdAt: string | null
  readonly splitDecisions: SplitDecisions
  readonly splitRatios: SplitRatios
  readonly dividendSkipped: string | null
  readonly sectors: ExposureShares | null
  readonly countries: ExposureShares | null
}

const asCurrency = (value: unknown): CurrencyCode | null =>
  CURRENCY_CODES.includes(value as CurrencyCode) ? (value as CurrencyCode) : null

const asKind = (value: unknown): HoldingKind =>
  HOLDING_KINDS.includes(value as HoldingKind) ? (value as HoldingKind) : 'other'

const asValuation = (value: unknown): ValuationSource =>
  VALUATION_SOURCES.includes(value as ValuationSource) ? (value as ValuationSource) : 'manual'

const asAccountType = (value: unknown): AccountType | null =>
  ACCOUNT_TYPES.includes(value as AccountType) ? (value as AccountType) : null

const asMoney = (value: unknown): Money | null => {
  const record = asRecord(value)
  const amount = asNumber(record?.['amount'])

  return amount === null
    ? null
    : {
        amount,
        currency: asCurrency(record?.['currency']),
        asOf: asIsoDate(record?.['asOf']),
      }
}

const toAccount = (record: Record<string, unknown>): readonly AccountDoc[] => {
  const id = asNumber(record['id'])

  return id === null
    ? []
    : [
        {
          id,
          name: asText(record['name']) ?? `Account ${id}`,
          type: asAccountType(record['type']),
          institution: asText(record['institution']),
          currency: asCurrency(record['currency']),
          archived: asFlag(record['archived']),
          notes: asText(record['notes']),
        },
      ]
}

const toHolding = (record: Record<string, unknown>): readonly HoldingDoc[] => {
  const id = asNumber(record['id'])

  return id === null
    ? []
    : [
        {
          id,
          name: asText(record['name']) ?? `Holding ${id}`,
          accountId: asRelationId(record['account']),
          kind: asKind(record['kind']),
          valuation: asValuation(record['valuation']),
          lifecycle: toHoldingLifecycle(record['lifecycle']),
          lifecycleChangedAt: asIsoDate(record['lifecycleChangedAt']),
          symbol: asText(record['symbol']),
          unitMultiplier: asNumber(record['unitMultiplier']),
          quantity: asNumber(record['quantity']) ?? 0,
          costBasis: asMoney(record['costBasis']),
          manualValue: asMoney(record['manualValue']),
          closedAt: asIsoDate(record['closedAt']),
          notes: asText(record['notes']),
          createdAt: asIsoDate(record['createdAt']),
          splitDecisions: splitDecisionsOf(record['splitDecisions']),
          splitRatios: splitRatiosOf(record['splitRatios']),
          dividendSkipped: asIsoDate(record['dividendSkipped']),
          sectors: exposureOf('sectors', record['sectors']),
          countries: exposureOf('countries', record['countries']),
        },
      ]
}

const readSettings = async (cms: KeyedCms): Promise<SettingsDoc> => {
  const record = asRecord(await cms.read('/api/user-settings/mine'))

  return {
    baseCurrency: asCurrency(record?.['baseCurrency']) ?? DEFAULT_USER_SETTINGS.baseCurrency,
    timeZone:
      canonicalTimeZone(asText(record?.['timeZone']) ?? '') ?? DEFAULT_USER_SETTINGS.timeZone,
    priceStaleAfterMinutes:
      asNumber(record?.['priceStaleAfterMinutes']) ?? DEFAULT_USER_SETTINGS.priceStaleAfterMinutes,
    fxStaleAfterHours:
      asNumber(record?.['fxStaleAfterHours']) ?? DEFAULT_USER_SETTINGS.fxStaleAfterHours,
    manualValueStaleAfterDays:
      asNumber(record?.['manualValueStaleAfterDays']) ??
      DEFAULT_USER_SETTINGS.manualValueStaleAfterDays,
    targets: readTargets(record?.['allocationTargets']),
  }
}

type Reader<T> = (record: Record<string, unknown>) => readonly T[]

const readPage = (cms: KeyedCms, path: string, params: Record<string, string>): Promise<unknown> =>
  cms.read(`${path}?${query({ depth: FLAT, ...params })}`)

const listed = async <T>(
  cms: KeyedCms,
  path: string,
  params: Record<string, string>,
  read: Reader<T>,
): Promise<Listed<T>> => {
  const payload = await readPage(cms, path, params)
  const rows = docsOf(payload).flatMap(read)

  return { rows, total: totalOf(payload, rows.length) }
}

const listedAll = async <T>(
  cms: KeyedCms,
  path: string,
  params: Record<string, string>,
  read: Reader<T>,
): Promise<Listed<T>> => {
  const { payloads } = await readPages((paging) => readPage(cms, path, { ...params, ...paging }), {
    limit: PAGE_LIMIT,
  })
  const rows = payloads.flatMap(docsOf).flatMap(read)

  return { rows, total: rows.length }
}

const listAccounts = (
  cms: KeyedCms,
  window: Window,
  where: Record<string, string> = {},
): Promise<Listed<AccountDoc>> =>
  listed(cms, '/api/accounts', { ...where, ...pageParams(window), sort: 'name,id' }, toAccount)

/** Everything a fund owns is longer than the rest of the row, and one tool reads it. */
const WITHOUT_CONTENTS = { 'select[contents]': 'false' } as const

const listHoldings = (
  cms: KeyedCms,
  window: Window,
  where: Record<string, string> = {},
): Promise<Listed<HoldingDoc>> =>
  listed(
    cms,
    '/api/holdings',
    { ...where, ...WITHOUT_CONTENTS, ...pageParams(window), sort: 'name,id' },
    toHolding,
  )

const listAllHoldings = (
  cms: KeyedCms,
  where: Record<string, string> = {},
): Promise<Listed<HoldingDoc>> =>
  listedAll(cms, '/api/holdings', { ...where, ...WITHOUT_CONTENTS, sort: 'name,id' }, toHolding)

const listOpenHoldings = (cms: KeyedCms): Promise<Listed<HoldingDoc>> =>
  listAllHoldings(cms, { 'where[closedAt][exists]': 'false' })

/** What each open fund owns, by the id of the holding, where the member brought its file. */
const readFundContents = async (cms: KeyedCms): Promise<ReadonlyMap<number, FundContents>> => {
  const { rows } = await listedAll(
    cms,
    '/api/holdings',
    {
      'where[kind][in]': 'etf,fund',
      'where[contents][exists]': 'true',
      'select[contents]': 'true',
      sort: 'id',
    },
    (record) => {
      const id = asNumber(record['id'])
      const contents = fundContentsOf(record['contents'])
      return id === null || contents === null ? [] : [[id, contents] as const]
    },
  )
  return new Map(rows)
}

export type { HoldingDoc, Listed, Money, SettingsDoc }
export {
  asCurrency,
  listAccounts,
  listAllHoldings,
  listed,
  listedAll,
  listHoldings,
  listOpenHoldings,
  readFundContents,
  readPage,
  readSettings,
  toAccount,
  toHolding,
}
