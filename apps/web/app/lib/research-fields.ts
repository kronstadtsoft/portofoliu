import {
  isPlainLexical,
  isSameText,
  lexicalFromText,
  plainDecimal,
  RESEARCH_STATUSES,
  type ResearchStatus,
  textFromLexical,
  VALUATION_METHODS,
  type ValuationMethod,
} from '@portfolio/shared'
import { phrase, said, t } from '../i18n/text'
import { buyZoneDraft, buyZoneOf } from './buy-zone'
import { type ChecklistItemRow, checklistDraft, readChecklistItems } from './checklist-items'
import { asArray, asNumber, asRecord, asText } from './cms-json'
import { currencyOf, type Draft, editedFromOf, numberOf, orNull, textOf } from './ledger-fields'
import {
  readScenarios,
  type ScenarioInput,
  scenarioDraft,
  scenarioRowsOf,
} from './research-scenarios'

export const PROSE_KEYS = ['thesis', 'bullCase', 'bearCase'] as const

export type ProseKey = (typeof PROSE_KEYS)[number]

export const PROSE_LABELS: Record<ProseKey, string> = {
  thesis: phrase('Thesis'),
  bullCase: phrase('Bull case'),
  bearCase: phrase('Bear case'),
}

export const PROSE_HINTS: Record<ProseKey, string> = {
  thesis: phrase('Why this business, in your own words. A blank line starts a new paragraph.'),
  bullCase: phrase('What has to go right, and what it is worth if it does.'),
  bearCase: phrase('What would break the thesis, honestly stated.'),
}

const VALUE_HINT = phrase('Per share. The gap to the latest price becomes the margin of safety.')

const LONDON_SYMBOL = /\.L$/i

/** London quotes come in pence and are stored in pounds, so a value typed in pence reads
 * as a hundred times too high. */
export function valueHintFor(quoteSymbol: string | undefined): string {
  return quoteSymbol !== undefined && LONDON_SYMBOL.test(quoteSymbol.trim())
    ? t('{VALUE_HINT} London prices are kept in pounds, not pence: 900p is 9.00 GBP.', {
        VALUE_HINT: said(VALUE_HINT),
      })
    : said(VALUE_HINT)
}

const IMPLAUSIBLE_RATIO = 20

export function implausibleValueNote(
  valuePerShare: number | null,
  price: number | null,
  currency: string | null,
): string | null {
  if (valuePerShare === null || price === null || price <= 0) {
    return null
  }
  if (valuePerShare <= price * IMPLAUSIBLE_RATIO) {
    return null
  }
  const pence =
    currency === 'GBP'
      ? ` ${t('London prices are kept in pounds: a value typed in pence is a hundred times too high.')}`
      : ''
  const line = t(
    'The value per share is more than {times} times the latest price. Check it is per share and in the price’s currency.',
    { times: IMPLAUSIBLE_RATIO },
  )
  return `${line}${pence}`
}

export const REVISION_REASON_HINT = phrase(
  'One line on why the value moved — it is recorded in the note’s timeline.',
)

export const FORMATTED_NOTE = phrase(
  "This section carries formatting the in-app editor can't hold yet, so it stays as written.",
)

export const INDICATOR_FIELDS = [
  { key: 'pe', label: 'P/E', suffix: '' },
  { key: 'fcfYield', label: phrase('FCF yield'), suffix: '%' },
  { key: 'roic', label: 'ROIC', suffix: '%' },
  { key: 'debtToEbitda', label: phrase('Debt/EBITDA'), suffix: '×' },
  { key: 'revenueCagr5y', label: phrase('Revenue CAGR 5y'), suffix: '%' },
  { key: 'ownerEarningsYield', label: phrase('Owner earnings'), suffix: '%' },
] as const

export const INDICATOR_FORM_LABELS: Record<(typeof INDICATOR_FIELDS)[number]['key'], string> = {
  pe: 'P/E',
  fcfYield: phrase('FCF yield %'),
  roic: 'ROIC %',
  debtToEbitda: phrase('Debt / EBITDA'),
  revenueCagr5y: phrase('Revenue CAGR 5y %'),
  ownerEarningsYield: phrase('Owner earnings yield %'),
}

export interface ProseSection {
  readonly key: ProseKey
  readonly label: string
  readonly editable: boolean
  readonly text: string
  readonly doc: unknown
}

export function proseSections(doc: Record<string, unknown> | null): readonly ProseSection[] {
  return PROSE_KEYS.map((key) => {
    const value = doc === null ? null : (doc[key] ?? null)
    const editable = isPlainLexical(value)
    return {
      key,
      label: PROSE_LABELS[key],
      editable,
      text: editable ? textFromLexical(value) : '',
      doc: value,
    }
  })
}

export function editableProse(doc: Record<string, unknown> | null): readonly ProseKey[] {
  return proseSections(doc)
    .filter((section) => section.editable)
    .map((section) => section.key)
}

function statusOf(form: FormData): ResearchStatus {
  const raw = textOf(form, 'status')
  return RESEARCH_STATUSES.includes(raw as ResearchStatus) ? (raw as ResearchStatus) : 'watchlist'
}

function methodOf(form: FormData): ValuationMethod | null {
  const raw = textOf(form, 'intrinsicValue.method')
  return VALUATION_METHODS.includes(raw as ValuationMethod) ? (raw as ValuationMethod) : null
}

function indicatorsOf(form: FormData): Record<string, unknown> {
  const indicators: Record<string, unknown> = {}
  for (const field of INDICATOR_FIELDS) {
    indicators[field.key] = numberOf(form, `indicators.${field.key}`)
  }
  return indicators
}

export interface StoredValuation {
  readonly valuePerShare: number | null
  readonly asOf: string | null
}

export const NO_VALUATION: StoredValuation = { valuePerShare: null, asOf: null }

function valuedAt(valuePerShare: number | null, stored: StoredValuation, now: Date): string | null {
  if (valuePerShare === null) {
    return null
  }
  const unchanged = valuePerShare === stored.valuePerShare && stored.asOf !== null
  return unchanged ? stored.asOf : now.toISOString()
}

function intrinsicOf(
  form: FormData,
  stored: StoredValuation,
  now: Date,
  scenarios: readonly ScenarioInput[],
): Record<string, unknown> {
  const valuePerShare = numberOf(form, 'intrinsicValue.valuePerShare')
  const denominated = valuePerShare !== null || scenarios.some((row) => row.valuePerShare !== null)
  return {
    valuePerShare,
    currency: denominated ? currencyOf(form, 'intrinsicValue.currency') : null,
    method: methodOf(form),
    notes: orNull(textOf(form, 'intrinsicValue.notes')),
    asOf: valuedAt(valuePerShare, stored, now),
  }
}

export interface ResearchBodyOptions {
  readonly tags: readonly number[]
  readonly prose: readonly ProseKey[]
  /** The note as it is stored. A text that was not touched is not sent again. */
  readonly note: Record<string, unknown> | null
  readonly stored: StoredValuation
  readonly now: Date
  readonly checklistTemplate: number | null
  readonly checklistItems: readonly ChecklistItemRow[]
}

export function researchBody(
  form: FormData,
  options: ResearchBodyOptions,
): Record<string, unknown> {
  const scenarios = scenarioRowsOf(form)
  const body: Record<string, unknown> = {
    company: textOf(form, 'company'),
    ticker: orNull(textOf(form, 'ticker')),
    quoteSymbol: orNull(textOf(form, 'quoteSymbol')),
    status: statusOf(form),
    tags: [...options.tags],
    description: orNull(textOf(form, 'description')),
    intrinsicValue: intrinsicOf(form, options.stored, options.now, scenarios),
    buyZone: buyZoneOf(form),
    revisionReason: orNull(textOf(form, 'revisionReason')),
    expectedReturn: {
      annualizedPct: numberOf(form, 'expectedReturn.annualizedPct'),
      horizonYears: numberOf(form, 'expectedReturn.horizonYears'),
      notes: orNull(textOf(form, 'expectedReturn.notes')),
    },
    scenarios: [...scenarios],
    checklistTemplate: options.checklistTemplate,
    checklistItems: [...options.checklistItems],
    indicators: indicatorsOf(form),
  }
  for (const key of options.prose) {
    const text = textOf(form, key)
    if (options.note === null || !isSameText(options.note[key], text)) {
      body[key] = lexicalFromText(text)
    }
  }
  return body
}

function moneyDraft(doc: Record<string, unknown>): Draft {
  const intrinsic = asRecord(doc['intrinsicValue'])
  const value = asNumber(intrinsic?.['valuePerShare'])
  return {
    'intrinsicValue.valuePerShare': value === null ? '' : plainDecimal(value),
    'intrinsicValue.currency': asText(intrinsic?.['currency']) ?? '',
    'intrinsicValue.method': asText(intrinsic?.['method']) ?? '',
    'intrinsicValue.notes': asText(intrinsic?.['notes']) ?? '',
  }
}

function groupDraft(doc: Record<string, unknown>): Draft {
  const expected = asRecord(doc['expectedReturn'])
  const annualized = asNumber(expected?.['annualizedPct'])
  const horizon = asNumber(expected?.['horizonYears'])
  return {
    'expectedReturn.annualizedPct': annualized === null ? '' : plainDecimal(annualized),
    'expectedReturn.horizonYears': horizon === null ? '' : plainDecimal(horizon),
    'expectedReturn.notes': asText(expected?.['notes']) ?? '',
  }
}

function indicatorDraft(doc: Record<string, unknown>): Draft {
  const indicators = asRecord(doc['indicators'])
  const draft: Record<string, string> = {}
  for (const field of INDICATOR_FIELDS) {
    const value = asNumber(indicators?.[field.key])
    draft[`indicators.${field.key}`] = value === null ? '' : plainDecimal(value)
  }
  return draft
}

export function chosenTemplateId(form: FormData): number | null {
  const id = Number(textOf(form, 'checklistTemplate'))
  return Number.isInteger(id) && id > 0 ? id : null
}

export function templateIdOf(doc: Record<string, unknown> | null): number | null {
  const value = doc?.['checklistTemplate']
  return asNumber(value) ?? asNumber(asRecord(value)?.['id'])
}

export function researchDraft(doc: Record<string, unknown>): Draft {
  const template = templateIdOf(doc)
  return {
    ...editedFromOf(doc),
    company: asText(doc['company']) ?? '',
    ticker: asText(doc['ticker']) ?? '',
    quoteSymbol: asText(doc['quoteSymbol']) ?? '',
    status: asText(doc['status']) ?? 'watchlist',
    description: asText(doc['description']) ?? '',
    ...moneyDraft(doc),
    ...buyZoneDraft(doc),
    ...scenarioDraft(readScenarios(doc['scenarios'])),
    ...groupDraft(doc),
    checklistTemplate: template === null ? '' : String(template),
    ...checklistDraft(readChecklistItems(doc['checklistItems'])),
    ...indicatorDraft(doc),
  }
}

export function storedValuation(doc: Record<string, unknown> | null): StoredValuation {
  const intrinsic = asRecord(doc?.['intrinsicValue'])
  return {
    valuePerShare: asNumber(intrinsic?.['valuePerShare']),
    asOf: asText(intrinsic?.['asOf']),
  }
}

export function tagIdsOf(form: FormData): readonly number[] {
  return form.getAll('tags').flatMap((value) => {
    const id = Number(typeof value === 'string' ? value : '')
    return Number.isInteger(id) && id > 0 ? [id] : []
  })
}

export function newTagNames(form: FormData): readonly string[] {
  const seen = new Set<string>()
  return textOf(form, 'newTag')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => {
      const key = name.toLowerCase()
      if (name === '' || seen.has(key)) {
        return false
      }
      seen.add(key)
      return true
    })
}

export interface UpdateRow {
  readonly id?: string
  readonly date: string
  readonly note: string
  readonly priceAtUpdate: number | null
}

export function existingUpdates(doc: Record<string, unknown> | null): readonly UpdateRow[] {
  return asArray(doc?.['updates']).flatMap((entry) => {
    const row = asRecord(entry)
    const date = asText(row?.['date'])
    const note = asText(row?.['note'])
    if (row === null || date === null || note === null) {
      return []
    }
    const id = asText(row['id'])
    const priceAtUpdate = asNumber(row['priceAtUpdate'])
    return [id === null ? { date, note, priceAtUpdate } : { id, date, note, priceAtUpdate }]
  })
}
