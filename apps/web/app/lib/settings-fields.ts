import {
  type AllocationTargets,
  CURRENCY_CODES,
  type CurrencyCode,
  canonicalTimeZone,
  DEFAULT_USER_SETTINGS,
  isDriftPoints,
  isSummaryEmail,
  LEDGER_UPSIDE_BASES,
  type LedgerUpsideBasis,
  MAX_ANCHORING_STREAK,
  MIN_ANCHORING_STREAK,
  passwordProblem,
  readTargets,
  SUPPORT_ADDRESS,
  type SummaryEmail,
} from '@portfolio/shared'
import { currentLanguage, isLanguage, type Language } from '../i18n/language'
import { phrase, t } from '../i18n/text'
import { asNumber, asRecord, asText } from './cms-json'
import { currencyOf, type Draft, decimalOf, orNull, textOf } from './ledger-fields'
import type { FieldErrors } from './payload-errors'

export const CURRENCY_WARNING = phrase(
  'Changing currency starts a fresh trend line. Daily totals are kept per currency.',
)

export const TAG_DELETE_NOTE = phrase('Notes keep working; they just lose this label.')

export const missingSettings = (): string =>
  t(
    'Your valuation settings were not created when you signed up. Write to {address} and they will be added. This page cannot create them.',
    { address: SUPPORT_ADDRESS },
  )

export const DEFAULT_TAG_COLOR = '#7a8ba6'

const WHOLE_NUMBER = phrase('Use a whole number, one or more.')

export interface ThresholdField {
  readonly name: 'priceStaleAfterMinutes' | 'fxStaleAfterHours' | 'manualValueStaleAfterDays'
  readonly label: string
  readonly hint: string
}

export const THRESHOLD_FIELDS: readonly ThresholdField[] = [
  {
    name: 'priceStaleAfterMinutes',
    label: phrase('A price counts as stale after (minutes)'),
    hint: phrase(
      'Flagged when no refresh has succeeded in this many minutes, even on a closed market.',
    ),
  },
  {
    name: 'fxStaleAfterHours',
    label: phrase('An exchange rate counts as stale after (hours)'),
    hint: phrase('Flagged when no refresh has succeeded in this many hours, even over a weekend.'),
  },
  {
    name: 'manualValueStaleAfterDays',
    label: phrase('A hand-entered value counts as stale after (days)'),
    hint: phrase('Flagged when you have not updated the value in this many days.'),
  },
]

export const ANCHORING_THRESHOLD_LABEL = phrase(
  'Say the valuation is tracking the price after (revisions)',
)

export const ANCHORING_THRESHOLD_HINT = phrase(
  'How many consecutive revisions must follow the preceding 30-day price move before a note says so. Between 2 and 10.',
)

export const ANCHORING_FLAG_LABEL = phrase('Point out a valuation that keeps following the price')

export const ANCHORING_FLAG_HINT = phrase(
  'A short line on the note asking you to reread your own reasons. Nothing is hidden either way.',
)

export const UPSIDE_BASIS_HINT = phrase(
  'Point estimate measures the gap to the value per share. Expected value uses the probability-weighted scenarios instead, where a note has them.',
)

export interface LedgerSettings {
  readonly id: number | null
  readonly updatedAt: string | null
  readonly baseCurrency: CurrencyCode
  readonly priceStaleAfterMinutes: number
  readonly fxStaleAfterHours: number
  readonly manualValueStaleAfterDays: number
  readonly ledgerUpsideBasis: LedgerUpsideBasis
  readonly anchoringStreakThreshold: number
  readonly anchoringFlagEnabled: boolean
  readonly timeZone: string
  /** Of the emails about the ledger. Null until the member saved an alert or the settings. */
  readonly emailLanguage: Language | null
  readonly targets: AllocationTargets | null
  /** How far a category may be from its target before the member is told. Null for never. */
  readonly driftPoints: number | null
  readonly driftEmail: boolean
  /** How often a summary goes out by email. Null for never. */
  readonly summaryEmail: SummaryEmail | null
}

export const TIME_ZONE_HINT = phrase(
  'Every time, every "today" and every calendar window in the app is shown in this zone.',
)

const TIME_ZONE_UNKNOWN = phrase('Pick a time zone from the list.')

export function asTimeZone(value: unknown): string {
  return (typeof value === 'string' && canonicalTimeZone(value)) || DEFAULT_USER_SETTINGS.timeZone
}

function asCurrency(value: unknown): CurrencyCode | null {
  return CURRENCY_CODES.includes(value as CurrencyCode) ? (value as CurrencyCode) : null
}

export function asAnchoringFlag(value: unknown): boolean {
  return typeof value === 'boolean' ? value : DEFAULT_USER_SETTINGS.anchoringFlagEnabled
}

function isAnchoringStreak(value: number | null): value is number {
  return (
    value !== null &&
    Number.isInteger(value) &&
    value >= MIN_ANCHORING_STREAK &&
    value <= MAX_ANCHORING_STREAK
  )
}

export function asAnchoringThreshold(value: unknown): number {
  const streak = asNumber(value)
  return isAnchoringStreak(streak) ? streak : DEFAULT_USER_SETTINGS.anchoringStreakThreshold
}

export function asUpsideBasis(value: unknown): LedgerUpsideBasis | null {
  return LEDGER_UPSIDE_BASES.includes(value as LedgerUpsideBasis)
    ? (value as LedgerUpsideBasis)
    : null
}

export function readSettings(body: unknown): LedgerSettings {
  const record = asRecord(body)
  const number = (field: ThresholdField['name']): number =>
    asNumber(record?.[field]) ?? DEFAULT_USER_SETTINGS[field]
  return {
    id: asNumber(record?.['id']),
    updatedAt: asText(record?.['updatedAt']),
    baseCurrency: asCurrency(record?.['baseCurrency']) ?? DEFAULT_USER_SETTINGS.baseCurrency,
    priceStaleAfterMinutes: number('priceStaleAfterMinutes'),
    fxStaleAfterHours: number('fxStaleAfterHours'),
    manualValueStaleAfterDays: number('manualValueStaleAfterDays'),
    ledgerUpsideBasis:
      asUpsideBasis(record?.['ledgerUpsideBasis']) ?? DEFAULT_USER_SETTINGS.ledgerUpsideBasis,
    anchoringStreakThreshold: asAnchoringThreshold(record?.['anchoringStreakThreshold']),
    anchoringFlagEnabled: asAnchoringFlag(record?.['anchoringFlagEnabled']),
    timeZone: asTimeZone(record?.['timeZone']),
    emailLanguage: isLanguage(record?.['emailLanguage']) ? record['emailLanguage'] : null,
    targets: readTargets(record?.['allocationTargets']),
    driftPoints: isDriftPoints(record?.['driftPoints']) ? record['driftPoints'] : null,
    driftEmail: record?.['driftEmail'] === true,
    summaryEmail: isSummaryEmail(record?.['summaryEmail']) ? record['summaryEmail'] : null,
  }
}

export function settingsDraft(settings: LedgerSettings): Draft {
  return {
    baseCurrency: settings.baseCurrency,
    priceStaleAfterMinutes: String(settings.priceStaleAfterMinutes),
    fxStaleAfterHours: String(settings.fxStaleAfterHours),
    manualValueStaleAfterDays: String(settings.manualValueStaleAfterDays),
    ledgerUpsideBasis: settings.ledgerUpsideBasis,
    anchoringStreakThreshold: String(settings.anchoringStreakThreshold),
    anchoringFlagEnabled: settings.anchoringFlagEnabled ? 'true' : '',
    timeZone: settings.timeZone,
    emailLanguage: settings.emailLanguage ?? currentLanguage(),
    summaryEmail: settings.summaryEmail ?? '',
  }
}

export interface SettingsInput {
  readonly body: Record<string, unknown>
  readonly fields: FieldErrors
}

function wholeOf(form: FormData, name: string): number | null {
  const entry = decimalOf(form, name)
  return entry.kind === 'number' && Number.isInteger(entry.value) ? entry.value : null
}

export function settingsInput(form: FormData): SettingsInput {
  const body: Record<string, unknown> = {
    baseCurrency: currencyOf(form, 'baseCurrency') ?? DEFAULT_USER_SETTINGS.baseCurrency,
    ledgerUpsideBasis:
      asUpsideBasis(textOf(form, 'ledgerUpsideBasis')) ?? DEFAULT_USER_SETTINGS.ledgerUpsideBasis,
    anchoringFlagEnabled: textOf(form, 'anchoringFlagEnabled') === 'true',
  }
  const fields: Record<string, string> = {}
  for (const field of THRESHOLD_FIELDS) {
    const value = wholeOf(form, field.name)
    if (value === null || value < 1) {
      fields[field.name] = WHOLE_NUMBER
    } else {
      body[field.name] = value
    }
  }
  const streak = wholeOf(form, 'anchoringStreakThreshold')
  if (isAnchoringStreak(streak)) {
    body['anchoringStreakThreshold'] = streak
  } else {
    fields['anchoringStreakThreshold'] = t('Use a whole number between {least} and {most}.', {
      least: MIN_ANCHORING_STREAK,
      most: MAX_ANCHORING_STREAK,
    })
  }
  const emailLanguage = textOf(form, 'emailLanguage')
  if (isLanguage(emailLanguage)) {
    body['emailLanguage'] = emailLanguage
  }
  const summaryEmail = textOf(form, 'summaryEmail')
  body['summaryEmail'] = isSummaryEmail(summaryEmail) ? summaryEmail : null
  const timeZone = canonicalTimeZone(textOf(form, 'timeZone'))
  if (timeZone === null) {
    fields['timeZone'] = TIME_ZONE_UNKNOWN
  } else {
    body['timeZone'] = timeZone
  }
  return { body, fields }
}

export interface SettingsTag {
  readonly id: number
  readonly name: string
  readonly color: string
}

export function readSettingsTags(docs: readonly Record<string, unknown>[]): readonly SettingsTag[] {
  return docs.flatMap((doc) => {
    const id = asNumber(doc['id'])
    const name = asText(doc['name'])
    return id === null || name === null
      ? []
      : [{ id, name, color: asText(doc['color']) ?? DEFAULT_TAG_COLOR }]
  })
}

export function tagBody(form: FormData): Record<string, unknown> {
  return { name: textOf(form, 'name'), color: orNull(textOf(form, 'color')) }
}

export function rawOf(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === 'string' ? value : ''
}

export const EXPORT_LEDE = phrase(
  'One ZIP file with everything in your ledger: every record in JSON, tables in CSV for a spreadsheet, the saved history of your holdings, research notes and methodology, and every document you uploaded. It is built when you ask and is not kept anywhere.',
)

const EXPORT_REFUSALS = {
  wait: phrase('One copy at a time. Wait a minute and download it again.'),
  failed: phrase(
    'The copy could not be built, and nothing was changed. Try again, or write to {address} and a copy will be sent to you.',
  ),
} as const

export type ExportRefusal = keyof typeof EXPORT_REFUSALS

export const exportRefusal = (reason: ExportRefusal): string =>
  t(EXPORT_REFUSALS[reason], { address: SUPPORT_ADDRESS })

export const isExportRefusal = (value: string | null): value is ExportRefusal =>
  value !== null && Object.hasOwn(EXPORT_REFUSALS, value)

export const DELETION_LEDE = phrase(
  'Everything in your ledger goes at once: accounts, holdings, transactions, research notes, documents, calendar entries, alerts, tags and your settings. The live record is deleted immediately, and the backup copies age out on their own, none kept beyond about twelve months.',
)

export const FAREWELL_NOTE = phrase(
  'Accounts, holdings, transactions, research notes, documents, calendar entries, alerts, tags and settings were deleted, and the session on this browser has ended. Backup copies age out on their own, none kept beyond about twelve months, and nothing reads from them but a disaster recovery. Signing up again starts a new, empty ledger.',
)

export const DELETION_LABEL = phrase('Type your email address to confirm')

const DELETION_UNCONFIRMED = phrase('Type the address you sign in with to confirm.')

const DELETION_MISMATCH = phrase(
  'That is not the address you sign in with, so nothing was deleted.',
)

export const CURRENT_PASSWORD_MISSING = phrase('Type the password you use now.')

export const WRONG_CURRENT_PASSWORD = phrase('That is not the password you have now.')

export const currentPasswordProblem = (form: FormData): FieldErrors =>
  rawOf(form, 'currentPassword') === '' ? { currentPassword: CURRENT_PASSWORD_MISSING } : {}

export function deletionProblem(
  form: FormData,
  email: string,
  requirePassword = true,
): FieldErrors {
  const passwordErr = requirePassword ? currentPasswordProblem(form) : {}
  const typed = rawOf(form, 'confirmEmail').trim()
  if (typed === '') {
    return { confirmEmail: DELETION_UNCONFIRMED, ...passwordErr }
  }
  return typed.toLowerCase() === email.trim().toLowerCase()
    ? passwordErr
    : { confirmEmail: DELETION_MISMATCH, ...passwordErr }
}

export function passwordChangeProblem(
  form: FormData,
  email: string,
  requireCurrent = true,
): FieldErrors {
  if (requireCurrent) {
    const missing = currentPasswordProblem(form)
    if (Object.keys(missing).length > 0) {
      return missing
    }
  }
  const next = rawOf(form, 'newPassword')
  const problem = passwordProblem(next, { email })
  if (problem !== null) {
    return { newPassword: problem }
  }
  return next === rawOf(form, 'confirmation')
    ? {}
    : { confirmation: t('Those two passwords are not the same.') }
}
