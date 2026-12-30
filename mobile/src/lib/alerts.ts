import { type AlertRule, isPriceAlertRule, readFiredSentence } from '@portfolio/shared'
import { counted, fill } from '@/i18n'
import type { Messages } from '@/i18n/messages'
import { formatQuantity, formatStamp, type LocaleCode } from './format'
import type { AlertBoard, AlertRow } from './types'

const HOURS_A_DAY = 24

const HOURS_A_WEEK = 168

/** Enough places for the price of a coin or a penny stock. */
const PRICE_PLACES = 8

const amountText = (value: number, locale: LocaleCode): string =>
  formatQuantity(value, locale, PRICE_PLACES)

export const priceText = (value: number, currency: string, locale: LocaleCode): string =>
  `${amountText(value, locale)}\u00A0${currency}`.trimEnd()

export function alertSentence(alert: AlertRow, t: Messages, locale: LocaleCode): string {
  const value =
    alert.threshold === null
      ? '—'
      : isPriceAlertRule(alert.rule)
        ? priceText(alert.threshold, alert.currency, locale)
        : amountText(alert.threshold, locale)
  return fill(t.alerts.sentence[alert.rule], { value })
}

/** What a fired alert said, in the language of the app. */
export function firedText(message: string, t: Messages, locale: LocaleCode): string {
  const fired = readFiredSentence(message)
  if (fired === null) {
    return message
  }
  const value = Number(fired.value ?? 0)
  const amount = amountText(value, locale)
  return fill(t.alerts.firedSentence[fired.rule], {
    symbol: fired.symbol,
    price: priceText(Number(fired.price), fired.currency, locale),
    value: fired.rule === 'day-move-exceeds-pct' && value > 0 ? `+${amount}` : amount,
  })
}

function cooldownText(hours: number, t: Messages): string {
  const { every } = t.alerts
  if (hours % HOURS_A_WEEK === 0) {
    return counted(every.weeks, hours / HOURS_A_WEEK)
  }
  return hours % HOURS_A_DAY === 0
    ? counted(every.days, hours / HOURS_A_DAY)
    : counted(every.hours, hours)
}

/** How often the alert may fire, and when it last did. */
export function alertHistory(
  alert: AlertRow,
  timeZone: string,
  t: Messages,
  locale: LocaleCode,
): string {
  const fired =
    alert.lastFiredAt === null
      ? t.alerts.neverFired
      : fill(t.alerts.fired, { when: formatStamp(alert.lastFiredAt, timeZone, locale) })
  return [
    ...(alert.paused ? [t.alerts.paused] : []),
    cooldownText(alert.cooldownHours, t),
    fired,
  ].join(' · ')
}

export type AlertDraft =
  | { readonly rule: 'enters-buy-zone' }
  | { readonly rule: AlertRule; readonly threshold: number; readonly currency?: string }

/** What a new alert is stored as, or null when the same one is already on the board. */
export function newAlert(rule: AlertRule, threshold: number, board: AlertBoard): AlertDraft | null {
  const draft: AlertDraft =
    rule === 'enters-buy-zone'
      ? { rule }
      : { rule, threshold, ...(isPriceAlertRule(rule) ? { currency: board.currency } : {}) }
  const same = board.rows.some(
    (row) =>
      row.rule === rule &&
      (rule === 'enters-buy-zone' ||
        (row.threshold === threshold &&
          (!isPriceAlertRule(rule) || row.currency === board.currency))),
  )
  return same ? null : draft
}

/** The screen a fired alert is about, from the website address the server gives. */
export function alertScreen(to: string | null): string | null {
  const [, kind, id] = /^\/(research|holdings)\/(\d+)/u.exec(to ?? '') ?? []
  if (id === undefined) {
    return null
  }
  return kind === 'research' ? `/research/${id}` : `/holding-alerts?id=${id}`
}
