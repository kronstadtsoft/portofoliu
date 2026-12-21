import {
  ageInMinutes,
  type LedgerUpsideBasis,
  type NetWorthPrice,
  RESEARCH_STATUSES,
  type ResearchStatus,
} from '@portfolio/shared'
import type { ResearchTag } from '../components/research-ui'
import { type BuyZoneGap, buyZoneGap, readBuyZone } from './buy-zone'
import { checklistScore, readChecklistItems } from './checklist-items'
import { asNumber, asRecord, asText } from './cms-json'
import { expectedValueOf } from './research-scenarios'

export const SORT_KEYS = ['company', 'score', 'return', 'margin', 'zone'] as const

export type SortKey = (typeof SORT_KEYS)[number]

export const NUMERIC_FIRST_DESC: readonly SortKey[] = ['score', 'return', 'margin', 'zone']

export interface EntryPrice {
  readonly price: number
  readonly currency: string
  readonly fetchedAt: string
  readonly checkedAt: string
  readonly stale: boolean
}

export interface Entry {
  readonly id: number
  readonly company: string
  readonly ticker: string | null
  readonly quoteSymbol: string | null
  readonly status: ResearchStatus
  readonly tags: readonly ResearchTag[]
  readonly score: number
  readonly scoreTotal: number
  readonly expectedReturn: number | null
  readonly lastPrice: EntryPrice | null
  readonly margin: number | null
  readonly marginBasis: LedgerUpsideBasis
  readonly zone: BuyZoneGap | null
}

export interface SortRef {
  readonly key: SortKey
  readonly desc: boolean
}

export function readTags(value: unknown): readonly ResearchTag[] {
  return (Array.isArray(value) ? (value as readonly unknown[]) : []).flatMap((entry) => {
    const tag = asRecord(entry)
    const id = asNumber(tag?.['id'])
    const name = asText(tag?.['name'])
    return tag === null || id === null || name === null
      ? []
      : [{ id, name, color: asText(tag['color']) }]
  })
}

export function readStatus(value: unknown): ResearchStatus {
  return RESEARCH_STATUSES.includes(value as ResearchStatus)
    ? (value as ResearchStatus)
    : 'watchlist'
}

export function quoteSymbolsOf(notes: readonly Record<string, unknown>[]): readonly string[] {
  return [...new Set(notes.flatMap((doc) => asText(doc['quoteSymbol']) ?? []))]
}

function parseSort(value: string | null): SortRef {
  const text = value ?? ''
  const desc = text.startsWith('-')
  const raw = desc ? text.slice(1) : text
  return { key: SORT_KEYS.includes(raw as SortKey) ? (raw as SortKey) : 'company', desc }
}

function valueFor(entry: Entry, key: SortKey): number | null {
  if (key === 'score') {
    return entry.scoreTotal === 0 ? null : entry.score / entry.scoreTotal
  }
  if (key === 'zone') {
    return entry.zone === null ? null : entry.zone.pct
  }
  return key === 'return' ? entry.expectedReturn : entry.margin
}

function tied(left: Entry, right: Entry, sort: SortRef): number {
  if (sort.key === 'score' && left.scoreTotal !== right.scoreTotal) {
    return (left.scoreTotal - right.scoreTotal) * (sort.desc ? -1 : 1)
  }
  return left.company.localeCompare(right.company)
}

function compare(left: Entry, right: Entry, sort: SortRef): number {
  if (sort.key === 'company') {
    return left.company.localeCompare(right.company) * (sort.desc ? -1 : 1)
  }
  const a = valueFor(left, sort.key)
  const b = valueFor(right, sort.key)
  if (a === null) {
    return b === null ? left.company.localeCompare(right.company) : 1
  }
  if (b === null) {
    return -1
  }
  if (a === b) {
    return tied(left, right, sort)
  }
  return (a - b) * (sort.desc ? -1 : 1)
}

export function marginFor(
  price: NetWorthPrice | undefined,
  valuePerShare: number | null,
  valueCurrency: string | null,
): number | null {
  if (price === undefined || valuePerShare === null || valuePerShare <= 0) {
    return null
  }
  return price.currency === valueCurrency
    ? ((valuePerShare - price.price) / valuePerShare) * 100
    : null
}

export function isPriceStale(checkedAt: string, now: Date, staleAfterMinutes: number): boolean {
  const age = ageInMinutes(checkedAt, now)
  return age === undefined || age > staleAfterMinutes
}

export interface UpsideValue {
  readonly value: number | null
  readonly basis: LedgerUpsideBasis
}

export const MARGIN_BASIS_TITLES: Record<LedgerUpsideBasis, string> = {
  ev: 'Against the probability-weighted scenario value',
  point: 'Against the value per share',
}

/** The value a margin of safety is measured against, by the member's chosen basis. A note
 * with no usable scenarios falls back to its value per share, and says so through `basis`. */
export function upsideValueOf(
  doc: Record<string, unknown>,
  upsideBasis: LedgerUpsideBasis,
): UpsideValue {
  const expectedValue = upsideBasis === 'ev' ? expectedValueOf(doc['scenarios']) : null
  return expectedValue === null
    ? { value: asNumber(asRecord(doc['intrinsicValue'])?.['valuePerShare']), basis: 'point' }
    : { value: expectedValue, basis: 'ev' }
}

function toEntry(doc: Record<string, unknown>, input: ResearchListInput): Entry {
  const quoteSymbol = asText(doc['quoteSymbol'])
  const price = quoteSymbol === null ? undefined : input.prices.get(quoteSymbol)
  const intrinsic = asRecord(doc['intrinsicValue'])
  const expected = asRecord(doc['expectedReturn'])
  const upside = upsideValueOf(doc, input.upsideBasis)
  const score = checklistScore(readChecklistItems(doc['checklistItems']))
  return {
    id: asNumber(doc['id']) ?? 0,
    company: asText(doc['company']) ?? 'Untitled',
    ticker: asText(doc['ticker']),
    quoteSymbol,
    status: readStatus(doc['status']),
    tags: readTags(doc['tags']),
    score: score.met,
    scoreTotal: score.total,
    expectedReturn: asNumber(expected?.['annualizedPct']),
    lastPrice:
      price === undefined
        ? null
        : {
            price: price.price,
            currency: price.currency,
            fetchedAt: price.fetchedAt,
            checkedAt: price.checkedAt,
            stale: isPriceStale(price.checkedAt, input.now, input.staleAfterMinutes),
          },
    margin: marginFor(price, upside.value, asText(intrinsic?.['currency'])),
    marginBasis: upside.basis,
    zone: buyZoneGap(price, readBuyZone(doc['buyZone'])),
  }
}

export interface ResearchListInput {
  readonly notes: readonly Record<string, unknown>[]
  readonly tags: readonly Record<string, unknown>[]
  readonly prices: ReadonlyMap<string, NetWorthPrice>
  readonly params: URLSearchParams
  readonly staleAfterMinutes: number
  readonly upsideBasis: LedgerUpsideBasis
  readonly now: Date
}

export function shapeResearchList(input: ResearchListInput) {
  const entries = input.notes.map((doc) => toEntry(doc, input))
  const status = input.params.get('status') ?? ''
  const tag = input.params.get('tag') ?? ''
  const rawQuery = input.params.get('q') ?? ''
  const needle = rawQuery.trim().toLowerCase()
  const sort = parseSort(input.params.get('sort'))

  const filtered = entries
    .filter((entry) => status === '' || entry.status === status)
    .filter((entry) => tag === '' || entry.tags.some((item) => String(item.id) === tag))
    .filter(
      (entry) =>
        needle === '' ||
        entry.company.toLowerCase().includes(needle) ||
        (entry.ticker ?? '').toLowerCase().includes(needle),
    )
    .sort((left, right) => compare(left, right, sort))

  return {
    entries: filtered,
    total: entries.length,
    tags: input.tags.map((doc) => ({
      id: asNumber(doc['id']) ?? 0,
      name: asText(doc['name']) ?? '',
    })),
    filters: { status, tag, query: rawQuery },
    sort,
  }
}
