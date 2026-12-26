import {
  ALERT_RULE_LABELS,
  ALERT_RULES,
  type AlertRule,
  alertSubjectPath,
  type FiredAlertLine,
  MIN_ALERT_COOLDOWN_HOURS,
} from '@portfolio/shared'
import type { AlertObstacle } from './alert-health'
import { asFlag, asNumber, asRecord, asText, docsOf } from './cms-json'
import { formatNumber } from './formats'

// A threshold is shown as written: a sub-cent level for a penny stock or a coin must not
// read as 0.00.
const THRESHOLD_FORMAT = new Intl.NumberFormat('en-IE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 8,
})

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

export const INBOX_UNAVAILABLE = 'Alerts could not be read just now. Nothing has been lost.'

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
        ago: timeAgo(firedAt, now) ?? 'at an unknown time',
        manageAt: manageAt(doc['alert']),
      },
    ]
  })
}

export function totalOf(body: unknown, fallback: number): number {
  return asNumber(asRecord(body)?.['totalDocs']) ?? fallback
}

const SLOTS: Record<AlertRule, string | null> = {
  'enters-buy-zone': null,
  'crosses-above': 'a price',
  'crosses-below': 'a price',
  'day-move-exceeds-pct': 'a %',
}

const lowered = (label: string): string => label.charAt(0).toLowerCase() + label.slice(1)

function thresholdText(rule: AlertRule, threshold: number, currency: string): string {
  if (rule === 'day-move-exceeds-pct') {
    return `${formatNumber(Math.abs(threshold), PCT_DIGITS)}%`
  }
  const amount = THRESHOLD_FORMAT.format(threshold)
  return currency === '' ? amount : `${amount} ${currency}`
}

export interface AlertRuleInput {
  readonly rule: AlertRule
  readonly threshold: number | null
  readonly currency: string
}

export function alertSentence(alert: AlertRuleInput): string {
  const label = lowered(ALERT_RULE_LABELS[alert.rule])
  const slot = SLOTS[alert.rule]
  if (slot === null) {
    return `Alerts when the price ${label}.`
  }
  if (alert.threshold === null) {
    return `Alerts when the price ${label} — no number is written, so it never fires.`
  }
  return `Alerts when the price ${label.replace(slot, thresholdText(alert.rule, alert.threshold, alert.currency))}.`
}

export function wholeCooldownHours(hours: number): number {
  return Math.max(MIN_ALERT_COOLDOWN_HOURS, Math.round(hours))
}

export function cooldownPhrase(hours: number): string {
  const whole = wholeCooldownHours(hours)
  if (whole % HOURS_A_WEEK === 0) {
    const weeks = whole / HOURS_A_WEEK
    return weeks === 1 ? 'at most once a week' : `at most once every ${weeks} weeks`
  }
  if (whole % HOURS_A_DAY === 0) {
    const days = whole / HOURS_A_DAY
    return days === 1 ? 'at most once a day' : `at most once every ${days} days`
  }
  return whole === 1 ? 'at most once an hour' : `at most once every ${whole} hours`
}

const counted = (value: number, unit: string): string =>
  `${value} ${unit}${value === 1 ? '' : 's'} ago`

export function timeAgo(iso: string | null, now: Date): string | null {
  if (iso === null) {
    return null
  }
  const since = now.getTime() - Date.parse(iso)
  if (!Number.isFinite(since)) {
    return null
  }
  if (since < MINUTE_MS) {
    return 'just now'
  }
  if (since < HOUR_MS) {
    return counted(Math.floor(since / MINUTE_MS), 'minute')
  }
  if (since < DAY_MS) {
    return counted(Math.floor(since / HOUR_MS), 'hour')
  }
  return counted(Math.floor(since / DAY_MS), 'day')
}

export function lastFiredPhrase(iso: string | null, now: Date): string {
  const ago = timeAgo(iso, now)
  return ago === null ? 'has not fired yet' : `last fired ${ago}`
}

export const NO_SYMBOL_TO_WATCH =
  'This note carries no symbol, so there is no price to watch it against.'

export const NO_FEED_TO_WATCH =
  'This holding has no price feed, so there is no price to watch it against.'

export const CLOSED_HOLDING =
  'This holding is closed, so its alerts no longer run. Reopen it to watch the price again.'

export const DELISTED_HOLDING =
  'This holding is marked delisted, so no new price comes in. Change its status to watch the price again.'

export function watchBlockedBecause(hasSymbol: boolean): string | null {
  return hasSymbol ? null : NO_SYMBOL_TO_WATCH
}

/** Why no alert can watch a holding, or null when one can. */
export function holdingUnwatched(
  doc: Record<string, unknown>,
): 'closed' | 'delisted' | 'no-feed' | null {
  if (asText(doc['closedAt']) !== null) {
    return 'closed'
  }
  if (doc['valuation'] !== 'price-feed' || asText(doc['symbol']) === null) {
    return 'no-feed'
  }
  return doc['lifecycle'] === 'delisted' ? 'delisted' : null
}

const UNWATCHED_TEXT = {
  closed: CLOSED_HOLDING,
  delisted: DELISTED_HOLDING,
  'no-feed': NO_FEED_TO_WATCH,
}

export function holdingWatchBlockedBecause(doc: Record<string, unknown>): string | null {
  const unwatched = holdingUnwatched(doc)
  return unwatched === null ? null : UNWATCHED_TEXT[unwatched]
}

export function subjectNoun(field: AlertSubjectField): string {
  return field === 'research' ? 'note' : 'holding'
}

export function zoneAlertBlockedBecause(hasZone: boolean): string | null {
  return hasZone ? null : 'Write a buy zone first and this alert can watch the price against it.'
}
