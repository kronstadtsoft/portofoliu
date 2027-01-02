import {
  type CurrencyCode,
  calendarDay,
  type DecimalMark,
  effectiveValuation,
  type HoldingKind,
  isIncome,
  isLiabilityKind,
  isPlainLexical,
  isTrade,
  type LedgerTransaction,
  type LedgerUpsideBasis,
  lexicalFromText,
  parseDecimal,
  parseTotal,
  plainDecimal,
  type ResearchStatus,
  type TransactionType,
  textFromLexical,
  type UnrecordedDividend,
  type ValuationSource,
} from '@portfolio/shared'
import type { RawHoldingDoc, ResearchDetailData, SettingsData } from './types'

/**
 * What the holding and research editors hold while a member types, and what a save sends.
 *
 * An edit sends only the fields the member changed. The app does not show every field a record
 * has, and it shows some of them simplified, so writing the whole form back would erase or
 * reword what it left out.
 */

export interface OpenedDraft<T> {
  readonly draft: T
  /** The version of the record the draft was read from; a save over a newer one is refused. */
  readonly updatedAt: string | null
}

export const same = (left: unknown, right: unknown): boolean =>
  JSON.stringify(left) === JSON.stringify(right)

/**
 * Whether an editor should move to the version of the record that has just arrived. An untouched
 * draft follows it. One the member has started keeps both its text and the version it came from,
 * so saving cannot pass over a change it never showed. `savedOver` is the version an open editor
 * has just saved over: until the next one arrives, following it would undo the save on screen.
 */
export function shouldFollow<T>(
  stored: OpenedDraft<T>,
  opened: OpenedDraft<T> | null,
  draft: T,
  savedOver?: string | null,
): boolean {
  if (savedOver && stored.updatedAt === savedOver) {
    return false
  }
  return opened === null || (!same(stored, opened) && same(draft, opened.draft))
}

/** Each currency with the amounts written in it. */
const AMOUNTS: Readonly<Record<string, readonly string[]>> = {
  manualCurrency: ['manualAmount'],
  costCurrency: ['costAmount'],
  currency: ['amount', 'taxWithheld', 'valuePerShare', 'scenarios'],
  zoneCurrency: ['buyZoneLow', 'buyZoneHigh'],
}

/**
 * A started draft moved onto a newer version of its record: the fields the member changed stay as
 * typed, and the others follow the record, so that saving writes back nothing they did not touch.
 * An amount means nothing without its currency, so where that differs they stay together.
 */
export function rebased<T extends object>(draft: T, opened: T, newer: T): T {
  const from = { ...opened } as Record<string, unknown>
  const to = { ...newer } as Record<string, unknown>
  const mine = { ...draft } as Record<string, unknown>
  const kept = new Set(Object.keys(mine).filter((key) => !same(mine[key], from[key])))
  for (const [currency, amounts] of Object.entries(AMOUNTS)) {
    const unit = [currency, ...amounts]
    if (!same(mine[currency], to[currency]) && unit.some((key) => kept.has(key))) {
      for (const key of unit) {
        kept.add(key)
      }
    }
  }
  return Object.fromEntries(
    Object.entries(mine).map(([key, value]) => [key, kept.has(key) ? value : to[key]]),
  ) as T
}

export type DraftProblem =
  | 'required'
  | 'number'
  | 'negative'
  | 'not-positive'
  | 'over-100'
  | 'drift-points'
  | 'date'

export type DraftProblems = Readonly<Record<string, DraftProblem>>

export type SaveBody =
  | { readonly ok: true; readonly body: Record<string, unknown> }
  | { readonly ok: false; readonly problems: DraftProblems }

interface FormRead {
  readonly body: Record<string, unknown>
  readonly problems: Record<string, DraftProblem>
}

/** A day that exists: 31 February is refused, not moved into March. */
export const isCalendarDay = (text: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && calendarDay(text) !== null

const orNull = (text: string): string | null => text.trim() || null

/** A stored number as this phone's keypad would type it, so it reads back as itself. */
export function numberText(value: number | null | undefined, mark: DecimalMark): string {
  return value === null || value === undefined ? '' : plainDecimal(value).replace('.', mark)
}

/** A stored total. One with three decimals gets a fourth, or it would read back as thousands. */
function totalText(value: number | null | undefined, mark: DecimalMark): string {
  const text = numberText(value, mark)
  const entry = parseTotal(text, mark)
  return entry.kind === 'number' && entry.ambiguous !== null ? `${text}0` : text
}

/** One that this version of the app does not know stays, so that a save does not replace it. */
function currencyOr(value: string | null | undefined, fallback: CurrencyCode): CurrencyCode {
  return /^[A-Z]{3}$/u.test(value ?? '') ? (value as CurrencyCode) : fallback
}

/** `total` is a sum of money, which is never negative and never has three decimals. */
type NumberRule = 'any' | 'not-negative' | 'total'

class Problems {
  readonly found: Record<string, DraftProblem> = {}
  readonly #mark: DecimalMark

  constructor(mark: DecimalMark) {
    this.#mark = mark
  }

  text(field: string, raw: string): string {
    const text = raw.trim()
    if (text === '') {
      this.found[field] = 'required'
    }
    return text
  }

  number(field: string, raw: string, rule: NumberRule = 'any'): number | null {
    const entry = (rule === 'total' ? parseTotal : parseDecimal)(raw, this.#mark)
    if (entry.kind === 'invalid') {
      this.found[field] = 'number'
      return null
    }
    if (entry.kind === 'empty') {
      return null
    }
    if (rule !== 'any' && entry.value < 0) {
      this.found[field] = 'negative'
    }
    return entry.value
  }

  requiredNumber(field: string, raw: string, rule: NumberRule = 'not-negative'): number | null {
    const value = this.number(field, raw, rule)
    if (value === null) {
      this.found[field] ??= 'required'
    }
    return value
  }

  positiveNumber(field: string, raw: string, rule?: NumberRule): number | null {
    const value = this.requiredNumber(field, raw, rule)
    if (value === 0) {
      this.found[field] = 'not-positive'
    }
    return value
  }
}

/**
 * Whether a stored version of a record holds a draft that was sent, given what is still to save
 * between the two. The reason for a revision says nothing: an editor opens without the last one,
 * so a draft that has one always has it to save.
 */
export const holdsSent = (left: SaveBody): boolean =>
  left.ok && Object.keys(left.body).every((field) => field === 'revisionReason')

/** The fields of `now` that differ from what the editor opened with; all of them for a new record. */
export function changedFields(
  now: Record<string, unknown>,
  opened: Record<string, unknown> | null,
): Record<string, unknown> {
  return opened === null
    ? now
    : Object.fromEntries(Object.entries(now).filter(([key, value]) => !same(value, opened[key])))
}

function changed(now: FormRead, opened: FormRead | null): SaveBody {
  return Object.keys(now.problems).length > 0
    ? { ok: false, problems: now.problems }
    : { ok: true, body: changedFields(now.body, opened?.body ?? null) }
}

export interface HoldingDraft {
  readonly name: string
  readonly kind: HoldingKind
  readonly accountId: number | null
  readonly valuation: ValuationSource
  readonly symbol: string
  readonly quantity: string
  readonly unitMultiplier: string
  readonly manualAmount: string
  readonly manualCurrency: CurrencyCode
  readonly costAmount: string
  readonly costCurrency: CurrencyCode
  readonly notes: string
}

export function newHoldingDraft(currency: CurrencyCode): HoldingDraft {
  return {
    name: '',
    kind: 'stock',
    accountId: null,
    valuation: 'price-feed',
    symbol: '',
    quantity: '',
    unitMultiplier: '1',
    manualAmount: '',
    manualCurrency: currency,
    costAmount: '',
    costCurrency: currency,
    notes: '',
  }
}

export function holdingDraftOf(
  holding: RawHoldingDoc,
  currency: CurrencyCode,
  mark: DecimalMark,
): HoldingDraft {
  return {
    name: holding.name,
    kind: holding.kind,
    accountId: holding.accountId,
    valuation: holding.valuation,
    symbol: holding.symbol ?? '',
    quantity: numberText(holding.quantity, mark),
    unitMultiplier: numberText(holding.unitMultiplier ?? 1, mark),
    manualAmount: totalText(holding.manualValue?.amount, mark),
    manualCurrency: currencyOr(holding.manualValue?.currency, currency),
    costAmount: totalText(holding.costBasis?.amount, mark),
    costCurrency: currencyOr(holding.costBasis?.currency, currency),
    notes: holding.notes ?? '',
  }
}

/** A debt has no market price, whatever the editor last had selected. */
export function valuationOf(draft: HoldingDraft): ValuationSource {
  return isLiabilityKind(draft.kind) ? 'manual' : draft.valuation
}

const NO_MONEY = { amount: null, currency: null, asOf: null }

function readCost(draft: HoldingDraft, read: Problems) {
  const amount = read.number('costAmount', draft.costAmount, 'total')
  return amount === null ? NO_MONEY : { amount, currency: draft.costCurrency }
}

/** One when nothing is written. Zero would value the holding at nothing, so it is refused. */
const multiplierIn = ({ unitMultiplier }: HoldingDraft, read: Problems): number | null =>
  unitMultiplier.trim() === '' ? 1 : read.positiveNumber('unitMultiplier', unitMultiplier)

function readHolding(draft: HoldingDraft, mark: DecimalMark): FormRead {
  const read = new Problems(mark)
  const valuation = valuationOf(draft)
  const shared = {
    name: read.text('name', draft.name),
    kind: draft.kind,
    account: draft.accountId,
    valuation,
    notes: orNull(draft.notes),
  }
  // The editor hides the cost of a debt, so a save leaves the one on record as it is.
  const paid = isLiabilityKind(draft.kind) ? {} : { costBasis: readCost(draft, read) }
  const priced =
    valuation === 'price-feed'
      ? {
          symbol: read.text('symbol', draft.symbol).toUpperCase(),
          quantity: read.requiredNumber('quantity', draft.quantity),
          unitMultiplier: multiplierIn(draft, read),
          manualValue: NO_MONEY,
        }
      : {
          symbol: null,
          manualValue: {
            amount: read.requiredNumber('manualAmount', draft.manualAmount, 'total'),
            currency: draft.manualCurrency,
          },
        }
  return { body: { ...shared, ...paid, ...priced }, problems: read.found }
}

/** `opened` is the draft the editor started from, or null for a new holding. */
export function holdingSave(
  draft: HoldingDraft,
  opened: HoldingDraft | null,
  mark: DecimalMark,
  now: Date,
): SaveBody {
  const save = changed(readHolding(draft, mark), opened === null ? null : readHolding(opened, mark))
  if (!save.ok) {
    return save
  }
  const { body } = save
  const isManual = valuationOf(draft) === 'manual'
  return {
    ok: true,
    body: {
      ...body,
      ...(opened === null && isManual ? { quantity: 1 } : {}),
      // Only a new value is dated today; an edit elsewhere must not make an old one look fresh.
      ...(isManual && body['manualValue'] !== undefined
        ? { manualValue: { ...(body['manualValue'] as object), asOf: now.toISOString() } }
        : {}),
    },
  }
}

export interface TransactionDraft {
  readonly type: TransactionType
  readonly date: string
  readonly quantity: string
  readonly amount: string
  readonly currency: CurrencyCode
  /** Kept back from income, on top of the amount. */
  readonly taxWithheld: string
  /** The holding already counts this trade, so recording it changes nothing else. */
  readonly included: boolean
  readonly notes: string
}

export const newTransactionDraft = (day: string, currency: CurrencyCode): TransactionDraft => ({
  type: 'buy',
  date: day,
  quantity: '',
  amount: '',
  currency,
  taxWithheld: '',
  included: false,
  notes: '',
})

/** What a dividend opens the form with. The member replaces the amount, which is before tax. */
export const dividendDraft = (
  dividend: Pick<UnrecordedDividend, 'amount' | 'currency'> | undefined,
  mark: DecimalMark,
  isHidden: boolean,
): Partial<TransactionDraft> => ({
  type: 'dividend',
  ...(dividend === undefined
    ? {}
    : { amount: isHidden ? '' : totalText(dividend.amount, mark), currency: dividend.currency }),
})

export const transactionDraftOf = (
  entry: LedgerTransaction,
  mark: DecimalMark,
): TransactionDraft => ({
  type: entry.type,
  date: entry.day,
  quantity: numberText(entry.quantity, mark),
  amount: totalText(entry.amount, mark),
  currency: entry.currency,
  taxWithheld: totalText(entry.taxWithheld ?? null, mark),
  included: !entry.changesHolding,
  notes: entry.notes ?? '',
})

function readTransaction(draft: TransactionDraft, mark: DecimalMark): FormRead {
  const read = new Problems(mark)
  const day = draft.date.trim()
  if (!isCalendarDay(day)) {
    read.found['date'] = 'date'
  }
  const trade = isTrade(draft.type)
  const body = {
    type: draft.type,
    date: `${day}T00:00:00.000Z`,
    quantity: trade ? read.positiveNumber('quantity', draft.quantity) : null,
    // Shares can be given for nothing; income of nothing is not income.
    amount: trade
      ? read.requiredNumber('amount', draft.amount, 'total')
      : read.positiveNumber('amount', draft.amount, 'total'),
    currency: draft.currency,
    taxWithheld: isIncome(draft.type)
      ? read.number('taxWithheld', draft.taxWithheld, 'total')
      : null,
    notes: orNull(draft.notes),
  }
  return { body, problems: read.found }
}

/** `opened` is the draft the editor started from, or null for a new transaction. */
export function transactionSave(
  draft: TransactionDraft,
  opened: TransactionDraft | null,
  mark: DecimalMark,
): SaveBody {
  const save = changed(
    readTransaction(draft, mark),
    opened === null ? null : readTransaction(opened, mark),
  )
  return save.ok && opened === null
    ? { ok: true, body: { ...save.body, changesHolding: isTrade(draft.type) && !draft.included } }
    : save
}

export interface ScenarioDraft {
  readonly key: string
  readonly name: string
  readonly value: string
  readonly prob: string
  readonly note: string | null
  /** Whether the note already has this scenario, rather than the editor suggesting it. */
  readonly stored: boolean
}

export const PROSE = ['thesis', 'bullCase', 'bearCase'] as const

export type ProseField = (typeof PROSE)[number]

export interface ResearchDraft extends Readonly<Record<ProseField, string>> {
  readonly company: string
  readonly ticker: string
  readonly quoteSymbol: string
  readonly status: ResearchStatus
  readonly description: string
  readonly valuePerShare: string
  readonly currency: CurrencyCode
  readonly buyZoneLow: string
  readonly buyZoneHigh: string
  readonly zoneCurrency: CurrencyCode
  readonly revisionReason: string
  readonly scenarios: readonly ScenarioDraft[]
}

const suggested = (name: string, prob: string): ScenarioDraft => ({
  key: `suggested:${name}`,
  name,
  value: '',
  prob,
  note: null,
  stored: false,
})

const SUGGESTED_SCENARIOS = [
  suggested('Bear', '25'),
  suggested('Base', '50'),
  suggested('Bull', '25'),
]

export const newResearchDraft = (currency: CurrencyCode): ResearchDraft => ({
  company: '',
  ticker: '',
  quoteSymbol: '',
  status: 'watchlist',
  description: '',
  thesis: '',
  bullCase: '',
  bearCase: '',
  valuePerShare: '',
  currency,
  buyZoneLow: '',
  buyZoneHigh: '',
  zoneCurrency: currency,
  revisionReason: '',
  scenarios: SUGGESTED_SCENARIOS,
})

export function researchDraftOf(note: ResearchDetailData, mark: DecimalMark): ResearchDraft {
  const { valuation, buyZone, scenarios } = note
  const currency = currencyOr(valuation.currency ?? buyZone?.currency, 'EUR')
  return {
    company: note.company,
    ticker: note.ticker ?? '',
    quoteSymbol: note.quoteSymbol ?? '',
    status: note.status,
    description: note.description ?? '',
    thesis: textFromLexical(note.thesis),
    bullCase: textFromLexical(note.bullCase),
    bearCase: textFromLexical(note.bearCase),
    valuePerShare: numberText(valuation.valuePerShare, mark),
    currency,
    buyZoneLow: numberText(buyZone?.low, mark),
    buyZoneHigh: numberText(buyZone?.high, mark),
    zoneCurrency: currencyOr(buyZone?.currency, currency),
    revisionReason: '',
    scenarios:
      scenarios.rows.length === 0
        ? SUGGESTED_SCENARIOS
        : scenarios.rows.map((row) => ({
            key: row.id,
            name: row.name,
            value: numberText(row.valuePerShare, mark),
            prob: numberText(row.probabilityPct, mark),
            note: row.note,
            stored: true,
          })),
  }
}

/** The passages with formatting that plain text would lose, so the app shows but does not edit them. */
export function formattedProse(note: ResearchDetailData | null): readonly ProseField[] {
  return note === null ? [] : PROSE.filter((field) => !isPlainLexical(note[field]))
}

function readResearch(draft: ResearchDraft, mark: DecimalMark): FormRead {
  const read = new Problems(mark)
  const valuePerShare = read.number('valuePerShare', draft.valuePerShare)
  const low = read.number('buyZoneLow', draft.buyZoneLow)
  const high = read.number('buyZoneHigh', draft.buyZoneHigh)
  const scenarios = draft.scenarios.flatMap((row, index) => {
    const value = read.number(`scenarios.${index}.value`, row.value)
    const probabilityPct = read.number(`scenarios.${index}.prob`, row.prob, 'not-negative')
    return row.stored || value !== null
      ? [{ name: row.name, valuePerShare: value, probabilityPct, note: row.note }]
      : []
  })
  const denominated = valuePerShare !== null || scenarios.some((row) => row.valuePerShare !== null)
  const body = {
    company: read.text('company', draft.company),
    ticker: orNull(draft.ticker),
    quoteSymbol: orNull(draft.quoteSymbol)?.toUpperCase() ?? null,
    status: draft.status,
    description: orNull(draft.description),
    thesis: draft.thesis.trim(),
    bullCase: draft.bullCase.trim(),
    bearCase: draft.bearCase.trim(),
    intrinsicValue: { valuePerShare, currency: denominated ? draft.currency : null },
    buyZone: { low, high, currency: low === null && high === null ? null : draft.zoneCurrency },
    scenarios,
  }
  return { body, problems: read.found }
}

/** `opened` is the draft the editor started from, or null for a new note. */
export function researchSave(
  draft: ResearchDraft,
  opened: ResearchDraft | null,
  mark: DecimalMark,
  now: Date,
): SaveBody {
  const read = readResearch(draft, mark)
  const before = opened === null ? null : readResearch(opened, mark)
  const save = changed(read, before)
  if (!save.ok) {
    return save
  }
  const body: Record<string, unknown> = { ...save.body }
  for (const field of PROSE) {
    const text = body[field]
    if (typeof text === 'string') {
      body[field] = text === '' ? null : lexicalFromText(text)
    }
  }
  const { intrinsicValue } = body
  if (intrinsicValue !== undefined) {
    const { valuePerShare } = intrinsicValue as { readonly valuePerShare: number | null }
    body['intrinsicValue'] = {
      ...(intrinsicValue as object),
      asOf: valuePerShare === null ? null : now.toISOString(),
    }
  }
  const reason = orNull(draft.revisionReason)
  // The reason explains one revision, so a new one without a reason clears the last. Scenarios
  // value a note that has no value of its own, so moving one can be a revision too.
  const revised =
    before !== null &&
    (intrinsicValue !== undefined ||
      !same(effectiveValuation(read.body), effectiveValuation(before.body)))
  if (reason !== null || revised) {
    body['revisionReason'] = reason
  }
  return { ok: true, body }
}

/** The valuation settings as the editor holds them. */
export interface SettingsDraft {
  readonly baseCurrency: CurrencyCode
  readonly upsideBasis: LedgerUpsideBasis
  readonly priceStale: string
  readonly fxStale: string
  readonly manualStale: string
}

export const BLANK_SETTINGS_DRAFT: SettingsDraft = {
  baseCurrency: 'EUR',
  upsideBasis: 'point',
  priceStale: '',
  fxStale: '',
  manualStale: '',
}

export function settingsDraftOf(settings: SettingsData['settings']): SettingsDraft {
  return {
    baseCurrency: settings.baseCurrency,
    upsideBasis: settings.ledgerUpsideBasis,
    priceStale: String(settings.priceStaleAfterMinutes),
    fxStale: String(settings.fxStaleAfterHours),
    manualStale: String(settings.manualValueStaleAfterDays),
  }
}

function readValuationSettings(draft: SettingsDraft): FormRead {
  const problems: Record<string, DraftProblem> = {}
  const whole = (field: string, text: string): number => {
    const value = /^\d+$/u.test(text.trim()) ? Number(text) : 0
    if (value < 1) {
      problems[field] = 'number'
    }
    return value
  }
  return {
    body: {
      baseCurrency: draft.baseCurrency,
      ledgerUpsideBasis: draft.upsideBasis,
      priceStaleAfterMinutes: whole('priceStale', draft.priceStale),
      fxStaleAfterHours: whole('fxStale', draft.fxStale),
      manualValueStaleAfterDays: whole('manualStale', draft.manualStale),
    },
    problems,
  }
}

/** Only what the member changed, so that a setting changed on the web meanwhile stays. */
export const settingsSave = (draft: SettingsDraft, opened: SettingsDraft | null): SaveBody =>
  changed(readValuationSettings(draft), opened === null ? null : readValuationSettings(opened))
