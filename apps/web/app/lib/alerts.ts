import {
  ALERT_RULES,
  type AlertRule,
  alertSubjectPath,
  driftText,
  type FiredAlertLine,
  MIN_ALERT_COOLDOWN_HOURS,
  readDrift,
  readFiredSentence,
  TARGETS_PATH,
} from '@portfolio/shared'
import { currentLanguage } from '../i18n/language'
import { counted, phrase, type Text, t } from '../i18n/text'
import type { AlertObstacle } from './alert-health'
import { asFlag, asNumber, asRecord, asText, docsOf } from './cms-json'
import { formatNumber, locale } from './formats'

// A threshold is shown as written: a sub-cent level for a penny stock or a coin must not
// read as 0.00.
const THRESHOLD_DIGITS = {
  minimumFractionDigits: 2,
  maximumFractionDigits: 8,
}

const PCT_DIGITS = 1

const HOURS_A_DAY = 24

const HOURS_A_WEEK = 168

const MINUTE_MS = 60_000

const HOUR_MS = 3_600_000

const DAY_MS = 86_400_000

export interface AlertDoc {
  readonly id: number
  readonly rule: AlertRule
  readonly threshold: number | null
  readonly currency: string
  readonly active: boolean
  readonly cooldownHours: number
  readonly lastFiredAt: string | null
}

export interface AlertLine {
  readonly id: number
  readonly sentence: string
  readonly cooldown: string
  readonly lastFired: string
  readonly paused: boolean
  readonly warning: string | null
  /** What the sentences above are made from, for the phone, which writes them in Romanian too. */
  readonly rule: AlertRule
  readonly threshold: number | null
  readonly currency: string
  readonly cooldownHours: number
  readonly lastFiredAt: string | null
  readonly obstacle: AlertObstacle | null
}

export type AlertSubjectField = 'research' | 'holding'

export interface AlertSubject {
  readonly field: AlertSubjectField
  readonly id: string
}

export interface AlertBoard {
  readonly subject: AlertSubjectField
  readonly rows: readonly AlertLine[]
  readonly watchingZone: boolean
  readonly zoneAlertLive: boolean
  readonly blocked: string | null
  readonly zoneBlocked: string | null
}

export type InboxLine = FiredAlertLine

export interface AlertInbox {
  readonly rows: readonly InboxLine[]
  readonly more: number
  readonly unavailable: boolean
}

export const EMPTY_INBOX: AlertInbox = { rows: [], more: 0, unavailable: false }

export const UNREADABLE_INBOX: AlertInbox = { rows: [], more: 0, unavailable: true }

export const INBOX_UNAVAILABLE = phrase('Alerts could not be read just now. Nothing has been lost.')

const asRule = (value: unknown): AlertRule | null =>
  ALERT_RULES.includes(value as AlertRule) ? (value as AlertRule) : null

export function readAlerts(body: unknown): readonly AlertDoc[] {
  return docsOf(body).flatMap((doc) => {
    const id = asNumber(doc['id'])
    const rule = asRule(doc['rule'])
    if (id === null || rule === null) {
      return []
    }
    return [
      {
        id,
        rule,
        threshold: asNumber(doc['threshold']),
        currency: asText(doc['currency']) ?? '',
        active: asFlag(doc['active']),
        cooldownHours: asNumber(doc['cooldownHours']) ?? 0,
        lastFiredAt: asText(doc['lastFiredAt']),
      },
    ]
  })
}

const relationOf = (value: unknown): number | null =>
  asNumber(value) ?? asNumber(asRecord(value)?.['id'])

function manageAt(alert: unknown): string | null {
  const record = asRecord(alert)
  return record === null
    ? null
    : alertSubjectPath({
        research: relationOf(record['research']),
        holding: relationOf(record['holding']),
      })
}

export function readInboxLines(body: unknown, now: Date): readonly InboxLine[] {
  return docsOf(body).flatMap((doc) => {
    const id = asNumber(doc['id'])
    const message = asText(doc['message'])
    const firedAt = asText(doc['firedAt'])
    if (id === null || message === null) {
      return []
    }
    return [
      {
        id,
        message,
        price: asNumber(doc['price']),
        currency: asText(doc['currency']) ?? '',
        firedAt,
        ago: timeAgo(firedAt, now) ?? t('at an unknown time'),
        manageAt: readDrift(message) === null ? manageAt(doc['alert']) : TARGETS_PATH,
      },
    ]
  })
}

export function totalOf(body: unknown, fallback: number): number {
  return asNumber(asRecord(body)?.['totalDocs']) ?? fallback
}

function thresholdText(rule: AlertRule, threshold: number, currency: string): string {
  if (rule === 'day-move-exceeds-pct') {
    return `${formatNumber(Math.abs(threshold), PCT_DIGITS)}%`
  }
  const amount = threshold.toLocaleString(locale(), THRESHOLD_DIGITS)
  return currency === '' ? amount : `${amount} ${currency}`
}

export interface AlertRuleInput {
  readonly rule: AlertRule
  readonly threshold: number | null
  readonly currency: string
}

const SENTENCES: Record<AlertRule, { readonly set: Text; readonly unset: Text }> = {
  'enters-buy-zone': {
    set: phrase('Alerts when the price enters the buy zone.'),
    unset: phrase('Alerts when the price enters the buy zone.'),
  },
  'crosses-above': {
    set: phrase('Alerts when the price crosses above {threshold}.'),
    unset: phrase(
      'Alerts when the price crosses above a price — no number is written, so it never fires.',
    ),
  },
  'crosses-below': {
    set: phrase('Alerts when the price crosses below {threshold}.'),
    unset: phrase(
      'Alerts when the price crosses below a price — no number is written, so it never fires.',
    ),
  },
  'day-move-exceeds-pct': {
    set: phrase('Alerts when the price moves more than {threshold} from the previous close.'),
    unset: phrase(
      'Alerts when the price moves more than a % from the previous close — no number is written, so it never fires.',
    ),
  },
}

export function alertSentence({ rule, threshold, currency }: AlertRuleInput): string {
  const { set, unset } = SENTENCES[rule]
  return threshold === null
    ? t(unset)
    : t(set, { threshold: thresholdText(rule, threshold, currency) })
}

export function wholeCooldownHours(hours: number): number {
  return Math.max(MIN_ALERT_COOLDOWN_HOURS, Math.round(hours))
}

export function cooldownPhrase(hours: number): string {
  const whole = wholeCooldownHours(hours)
  if (whole % HOURS_A_WEEK === 0) {
    const weeks = whole / HOURS_A_WEEK
    return weeks === 1
      ? t('at most once a week')
      : t('at most once every {time}', { time: counted(weeks, 'week', 'weeks') })
  }
  if (whole % HOURS_A_DAY === 0) {
    const days = whole / HOURS_A_DAY
    return days === 1
      ? t('at most once a day')
      : t('at most once every {time}', { time: counted(days, 'day', 'days') })
  }
  return whole === 1
    ? t('at most once an hour')
    : t('at most once every {time}', { time: counted(whole, 'hour', 'hours') })
}

const ago = (value: number, one: Text, many: Text): string =>
  t('{time} ago', { time: counted(value, one, many) })

export function timeAgo(iso: string | null, now: Date): string | null {
  if (iso === null) {
    return null
  }
  const since = now.getTime() - Date.parse(iso)
  if (!Number.isFinite(since)) {
    return null
  }
  if (since < MINUTE_MS) {
    return t('just now')
  }
  if (since < HOUR_MS) {
    return ago(Math.floor(since / MINUTE_MS), 'minute', 'minutes')
  }
  if (since < DAY_MS) {
    return ago(Math.floor(since / HOUR_MS), 'hour', 'hours')
  }
  return ago(Math.floor(since / DAY_MS), 'day', 'days')
}

export function lastFiredPhrase(iso: string | null, now: Date): string {
  const last = timeAgo(iso, now)
  return last === null ? t('has not fired yet') : t('last fired {ago}', { ago: last })
}

export const NO_SYMBOL_TO_WATCH = phrase(
  'This note carries no symbol, so there is no price to watch it against.',
)

export const NO_FEED_TO_WATCH = phrase(
  'This holding has no price feed, so there is no price to watch it against.',
)

export const CLOSED_HOLDING = phrase(
  'This holding is closed, so its alerts no longer run. Reopen it to watch the price again.',
)

export const DELISTED_HOLDING = phrase(
  'This holding is marked delisted, so no new price comes in. Change its status to watch the price again.',
)

export type Unwatched = 'closed' | 'delisted' | 'no-feed' | 'no-symbol'

/** Why no alert can watch a note, or null when one can. */
export const noteUnwatched = (doc: Record<string, unknown>): 'no-symbol' | null =>
  asText(doc['quoteSymbol']) === null ? 'no-symbol' : null

export function watchBlockedBecause(hasSymbol: boolean): string | null {
  return hasSymbol ? null : NO_SYMBOL_TO_WATCH
}

/** Why no alert can watch a holding, or null when one can. */
export function holdingUnwatched(
  doc: Record<string, unknown>,
): Exclude<Unwatched, 'no-symbol'> | null {
  if (asText(doc['closedAt']) !== null) {
    return 'closed'
  }
  if (doc['valuation'] !== 'price-feed' || asText(doc['symbol']) === null) {
    return 'no-feed'
  }
  return doc['lifecycle'] === 'delisted' ? 'delisted' : null
}

const UNWATCHED_TEXT: Record<Unwatched, string> = {
  closed: CLOSED_HOLDING,
  delisted: DELISTED_HOLDING,
  'no-feed': NO_FEED_TO_WATCH,
  'no-symbol': NO_SYMBOL_TO_WATCH,
}

export const unwatchedText = (unwatched: Unwatched | null): string | null =>
  unwatched === null ? null : UNWATCHED_TEXT[unwatched]

export function holdingWatchBlockedBecause(doc: Record<string, unknown>): string | null {
  return unwatchedText(holdingUnwatched(doc))
}

export function subjectNoun(field: AlertSubjectField): string {
  return field === 'research' ? t('note') : t('holding')
}

export function zoneAlertBlockedBecause(hasZone: boolean): string | null {
  return hasZone ? null : t('Write a buy zone first and this alert can watch the price against it.')
}

const FIRED: Record<AlertRule, Text> = {
  'enters-buy-zone': phrase('{symbol} entered the buy zone at {price}'),
  'crosses-above': phrase('{symbol} crossed above {value} at {price}'),
  'crosses-below': phrase('{symbol} crossed below {value} at {price}'),
  'day-move-exceeds-pct': phrase('{symbol} moved {value}% from the previous close, at {price}'),
}

const figure = (written: string): string =>
  Number(written).toLocaleString(locale(), { maximumFractionDigits: 8 })

/** A stored alert in the language of the page. One that was written another way stays as it is. */
export function firedLine(message: string): string {
  const fired = readFiredSentence(message)
  if (fired === null) {
    return driftText(message, currentLanguage()) ?? message
  }
  const { rule, symbol, price, currency, value = '' } = fired
  return currentLanguage() === 'en'
    ? message
    : t(FIRED[rule], {
        symbol,
        price: `${figure(price)} ${currency}`,
        value: value === '' ? '' : figure(value),
      })
}
