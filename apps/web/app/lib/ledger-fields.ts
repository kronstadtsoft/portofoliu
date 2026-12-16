import {
  ACCOUNT_TYPES,
  type AccountType,
  CURRENCY_CODES,
  type CurrencyCode,
  HOLDING_KINDS,
  type HoldingKind,
  toHoldingLifecycle,
  type ValuationSource,
} from '@portfolio/shared'
import type { AccountOption } from './select-options'

export type Draft = Readonly<Partial<Record<string, string>>>

const FEED_KINDS: ReadonlySet<HoldingKind> = new Set<HoldingKind>([
  'stock',
  'etf',
  'fund',
  'crypto',
  'gold',
])

export function defaultValuationFor(kind: string): ValuationSource {
  return FEED_KINDS.has(kind as HoldingKind) ? 'price-feed' : 'manual'
}

export const HELD_DIRECTLY = ''

export const HELD_DIRECTLY_LABEL = 'Held directly'

const DIRECT_KINDS: ReadonlySet<HoldingKind> = new Set<HoldingKind>([
  'real-estate',
  'gold',
  'liability',
])

export function defaultAccountFor(kind: string, accounts: readonly AccountOption[]): string {
  if (DIRECT_KINDS.has(kind as HoldingKind)) {
    return HELD_DIRECTLY
  }
  return accounts.find((account) => !account.archived)?.value ?? HELD_DIRECTLY
}

const SAVED_KINDS = [
  'added',
  'updated',
  'deleted',
  'closed',
  'reopened',
  'logged',
  'confirmed',
] as const

export type SavedKind = (typeof SAVED_KINDS)[number]

export interface Saved {
  readonly kind: SavedKind
  readonly id: number | null
}

/** Reads the `?saved=…&id=…` a redirect left behind, so the destination can say what happened. */
export function savedOf(params: URLSearchParams): Saved | null {
  const kind = params.get('saved')
  if (!SAVED_KINDS.includes(kind as SavedKind)) {
    return null
  }
  const id = Number(params.get('id'))
  return { kind: kind as SavedKind, id: Number.isInteger(id) && id > 0 ? id : null }
}

export function textOf(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === 'string' ? value.trim() : ''
}

export function orNull(value: string): string | null {
  return value === '' ? null : value
}

export function numberOf(form: FormData, name: string): number | null {
  const raw = textOf(form, name)
  if (raw === '') {
    return null
  }
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : null
}

export function currencyOf(form: FormData, name: string): CurrencyCode | null {
  const raw = textOf(form, name)
  return CURRENCY_CODES.includes(raw as CurrencyCode) ? (raw as CurrencyCode) : null
}

function accountTypeOf(form: FormData): AccountType {
  const raw = textOf(form, 'type')
  return ACCOUNT_TYPES.includes(raw as AccountType) ? (raw as AccountType) : 'broker'
}

function kindOf(form: FormData): HoldingKind {
  const raw = textOf(form, 'kind')
  return HOLDING_KINDS.includes(raw as HoldingKind) ? (raw as HoldingKind) : 'stock'
}

export function accountBody(form: FormData, archivable: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: textOf(form, 'name'),
    type: accountTypeOf(form),
    currency: currencyOf(form, 'currency') ?? 'EUR',
    institution: orNull(textOf(form, 'institution')),
    notes: orNull(textOf(form, 'notes')),
  }
  if (archivable) {
    body['archived'] = form.get('archived') === 'true'
  }
  return body
}

interface Money {
  readonly amount: number | null
  readonly currency: CurrencyCode | null
  readonly asOf?: string | null
}

function moneyOf(form: FormData, name: string): Money {
  const amount = numberOf(form, `${name}.amount`)
  return { amount, currency: amount === null ? null : currencyOf(form, `${name}.currency`) }
}

export interface StoredManualValue {
  readonly amount: number | null
  readonly asOf: string | null
}

function manualValueOf(form: FormData, stored: StoredManualValue, now: Date): Money {
  const money = moneyOf(form, 'manualValue')
  if (money.amount === null) {
    return { amount: null, currency: null, asOf: null }
  }
  const unchanged = money.amount === stored.amount && stored.asOf !== null
  return { ...money, asOf: unchanged ? stored.asOf : now.toISOString() }
}

const EMPTY_MANUAL: Money = { amount: null, currency: null, asOf: null }

export function holdingBody(
  form: FormData,
  stored: StoredManualValue,
  now: Date,
): Record<string, unknown> {
  const feed = textOf(form, 'valuation') === 'price-feed'
  const body: Record<string, unknown> = {
    name: textOf(form, 'name'),
    account: numberOf(form, 'account'),
    kind: kindOf(form),
    valuation: feed ? 'price-feed' : 'manual',
    lifecycle: toHoldingLifecycle(textOf(form, 'lifecycle')),
    quantity: numberOf(form, feed ? 'feedQuantity' : 'manualQuantity') ?? 1,
    costBasis: moneyOf(form, 'costBasis'),
    notes: orNull(textOf(form, 'notes')),
  }
  if (feed) {
    return {
      ...body,
      symbol: orNull(textOf(form, 'symbol')),
      unitMultiplier: numberOf(form, 'unitMultiplier') ?? 1,
      manualValue: EMPTY_MANUAL,
    }
  }
  return {
    ...body,
    symbol: null,
    unitMultiplier: 1,
    manualValue: manualValueOf(form, stored, now),
  }
}

export function dateInputValue(iso: string | null): string {
  return iso === null ? '' : iso.slice(0, 10)
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function dayToIso(day: string): string | null {
  return DAY_PATTERN.test(day) ? `${day}T00:00:00.000Z` : null
}
