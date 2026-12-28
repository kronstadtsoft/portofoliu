import {
  ACCOUNT_TYPES,
  type AccountType,
  ambiguityRefusal,
  CURRENCY_CODES,
  type CurrencyCode,
  type DecimalEntry,
  dayIn,
  ECHOED_FIELD,
  HOLDING_KINDS,
  type HoldingKind,
  type HoldingLifecycle,
  parseDecimal,
  toHoldingLifecycle,
  type ValuationSource,
} from '@portfolio/shared'
import { phrase } from '../i18n/text'
import { asText } from './cms-json'
import { locale } from './formats'
import type { FormFailure } from './payload-errors'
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

export const HELD_DIRECTLY_LABEL = phrase('Held directly')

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
  'removed',
  'attached',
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

/** The hidden field every editor carries: the `updatedAt` of the row when the form was opened. */
export const EDITED_FROM = 'updatedAt'

/** An editor's draft entry for `EDITED_FROM`, read off the row the form opens on. */
export function editedFromOf(doc: Record<string, unknown>): Draft {
  return { [EDITED_FROM]: asText(doc['updatedAt']) ?? '' }
}

export function textOf(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === 'string' ? value.trim() : ''
}

export function orNull(value: string): string | null {
  return value === '' ? null : value
}

/** A typed value that cannot be saved as it stands, reported against the field it belongs to. */
export class FieldProblem extends Error {
  readonly field: string

  constructor(field: string, message: string) {
    super(message)
    this.field = field
  }
}

export function decimalOf(form: FormData, name: string): DecimalEntry {
  return parseDecimal(textOf(form, name))
}

/**
 * A typed number, or null when the field was left blank. One that cannot be read throws, so an
 * unreadable entry can never fall through to a default; `readForm` turns it into a field error.
 */
export function numberOf(form: FormData, name: string, field: string = name): number | null {
  const entry = decimalOf(form, name)
  if (entry.kind === 'invalid') {
    throw new FieldProblem(field, entry.reason)
  }
  if (entry.kind === 'empty') {
    return null
  }
  if (entry.ambiguous !== null && !form.getAll(ECHOED_FIELD).includes(name)) {
    throw new FieldProblem(field, ambiguityRefusal(entry.value, entry.ambiguous, locale()))
  }
  return entry.value
}

export type FormRead<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly failure: FormFailure }

export function readForm<T>(build: () => T): FormRead<T> {
  try {
    return { ok: true, value: build() }
  } catch (error) {
    if (error instanceof FieldProblem) {
      return { ok: false, failure: { message: null, fields: { [error.field]: error.message } } }
    }
    throw error
  }
}

/** A row id from a select. Ids are whole numbers, so they are never read as decimals. */
export function idOf(form: FormData, name: string): number | null {
  const raw = textOf(form, name)
  const id = Number(raw)
  return raw !== '' && Number.isSafeInteger(id) && id > 0 ? id : null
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
  return {
    amount,
    currency: amount === null ? null : currencyOf(form, `${name}.currency`),
  }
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

export const QUANTITY_REQUIRED = phrase(
  'Enter how many you hold. A priced holding is valued at price × quantity.',
)

function feedQuantityOf(form: FormData): number {
  const quantity = numberOf(form, 'feedQuantity', 'quantity')
  if (quantity === null) {
    throw new FieldProblem('quantity', QUANTITY_REQUIRED)
  }
  return quantity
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
    account: idOf(form, 'account'),
    kind: kindOf(form),
    valuation: feed ? 'price-feed' : 'manual',
    lifecycle: toHoldingLifecycle(textOf(form, 'lifecycle')),
    quantity: feed ? feedQuantityOf(form) : (numberOf(form, 'manualQuantity', 'quantity') ?? 1),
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

export interface HoldingRefreshSnapshot {
  readonly closedAt: string | null
  readonly valuation: string
  readonly lifecycle: HoldingLifecycle
  readonly symbol: string | null
}

/**
 * Only trigger an automatic price refresh after editing a holding when the saved holding is open,
 * priced by feed, not delisted, has a symbol, AND the edit introduced or revived pricing for it.
 */
export function shouldRefreshHoldingEdit(
  before: HoldingRefreshSnapshot,
  after: Omit<HoldingRefreshSnapshot, 'closedAt'>,
): boolean {
  if (
    before.closedAt !== null ||
    after.valuation !== 'price-feed' ||
    after.lifecycle === 'delisted' ||
    after.symbol === null
  ) {
    return false
  }
  return (
    after.symbol !== before.symbol ||
    before.valuation !== 'price-feed' ||
    before.lifecycle === 'delisted'
  )
}

/**
 * Only trigger an automatic price refresh after reopening a holding when it was previously closed,
 * is priced by feed, is not delisted, and carries a symbol.
 */
export function shouldRefreshHoldingReopen(before: HoldingRefreshSnapshot): boolean {
  return (
    before.closedAt !== null &&
    before.valuation === 'price-feed' &&
    before.lifecycle !== 'delisted' &&
    before.symbol !== null
  )
}

export function dateInputValue(iso: string | null): string {
  return iso === null ? '' : iso.slice(0, 10)
}

export function todayIso(timeZone: string): string {
  return dayIn(new Date(), timeZone)
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function dayToIso(day: string): string | null {
  return DAY_PATTERN.test(day) ? `${day}T00:00:00.000Z` : null
}
