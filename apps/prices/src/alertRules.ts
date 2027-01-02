import {
  type AlertRule,
  type CurrencyCode,
  firedSentence,
  priceDigits,
  roundTo,
} from '@portfolio/shared'
import { HOUR_MS } from './alertPolicy'
import type { BuyZone } from './cmsTypes'

const PCT_DECIMALS = 1

interface AlertInput {
  readonly rule: AlertRule
  readonly threshold: number | null
  readonly currency: CurrencyCode | null
  readonly lastFiredAt: string | null
  readonly cooldownHours: number
}

interface PricePoint {
  readonly price: number
  readonly currency: CurrencyCode
}

interface Reading {
  readonly symbol: string
  readonly price: number
  readonly currency: CurrencyCode
  readonly previous: PricePoint | null
  readonly close: PricePoint | null
  readonly zone: BuyZone | null
}

interface Firing {
  readonly message: string
  readonly price: number
  readonly currency: CurrencyCode
}

const amount = (value: number): string => value.toFixed(priceDigits(value))

const signedPct = (value: number): string => `${value > 0 ? '+' : ''}${value.toFixed(PCT_DECIMALS)}`

const firingOf = (
  rule: AlertRule,
  { symbol, price, currency }: Reading,
  value?: string,
): Firing => ({
  message: firedSentence({
    rule,
    symbol,
    price: amount(price),
    currency,
    ...(value === undefined ? {} : { value }),
  }),
  price,
  currency,
})

const comparable = (reading: Reading, point: PricePoint | null): number | null =>
  point === null || point.currency !== reading.currency ? null : point.price

const cooling = (alert: AlertInput, now: Date): boolean => {
  if (alert.lastFiredAt === null) {
    return false
  }

  const firedAt = Date.parse(alert.lastFiredAt)

  return !Number.isFinite(firedAt) || now.getTime() - firedAt < alert.cooldownHours * HOUR_MS
}

const inside = (zone: BuyZone, price: number): boolean =>
  (zone.low === null || price >= zone.low) && (zone.high === null || price <= zone.high)

const enteredZone = (reading: Reading): Firing | null => {
  const { zone } = reading
  const previous = comparable(reading, reading.previous)

  if (zone === null || zone.stale || zone.currency !== reading.currency || previous === null) {
    return null
  }

  if (inside(zone, previous) || !inside(zone, reading.price)) {
    return null
  }

  return firingOf('enters-buy-zone', reading)
}

const crossed = (alert: AlertInput, reading: Reading, above: boolean): Firing | null => {
  const previous = comparable(reading, reading.previous)
  const { threshold } = alert

  if (threshold === null || alert.currency !== reading.currency || previous === null) {
    return null
  }

  const arrived = above
    ? previous <= threshold && reading.price > threshold
    : previous >= threshold && reading.price < threshold

  if (!arrived) {
    return null
  }

  return firingOf(above ? 'crosses-above' : 'crosses-below', reading, amount(threshold))
}

const movedFromClose = (alert: AlertInput, reading: Reading): Firing | null => {
  const close = comparable(reading, reading.close)
  const previous = comparable(reading, reading.previous)
  const { threshold } = alert

  if (threshold === null || close === null || close <= 0 || previous === null) {
    return null
  }

  const band = Math.abs(threshold)
  // Rounded, because 107 against 100 comes out as a hair more than 7%.
  const moved = (price: number): number => roundTo(((price - close) / close) * 100, 9)
  const move = moved(reading.price)
  const before = moved(previous)

  // The rule says more than: a move of exactly the limit has not passed it yet.
  if (Math.abs(before) > band || Math.abs(move) <= band) {
    return null
  }

  return firingOf('day-move-exceeds-pct', reading, signedPct(move))
}

const evaluateAlert = (alert: AlertInput, reading: Reading, now: Date): Firing | null => {
  if (cooling(alert, now)) {
    return null
  }

  if (alert.rule === 'enters-buy-zone') {
    return enteredZone(reading)
  }

  if (alert.rule === 'crosses-above') {
    return crossed(alert, reading, true)
  }

  if (alert.rule === 'crosses-below') {
    return crossed(alert, reading, false)
  }

  return movedFromClose(alert, reading)
}

export type { AlertInput, Firing, PricePoint, Reading }
export { evaluateAlert }
