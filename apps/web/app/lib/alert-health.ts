import { isPriceAlertRule } from '@portfolio/shared'
import { phrase, t } from '../i18n/text'
import type { AlertDoc, AlertRuleInput } from './alerts'

export interface WatchContext {
  readonly hasSymbol: boolean
  readonly quoteCurrency: string | null
  readonly quotePrice: number | null
  readonly hasZone: boolean
  readonly zoneCurrency: string | null
}

export const NO_ZONE_TO_WATCH = phrase(
  'There is no buy zone on this note, so this alert has nothing to compare a price against.',
)

/** Why an alert cannot fire yet, with the currency it is written in and the latest price's. */
export interface AlertObstacle {
  readonly code: 'no-zone' | 'zone-currency' | 'currency' | 'already-below' | 'already-above'
  readonly written: string
  readonly quote: string
}

export function alertObstacle(alert: AlertDoc, watch: WatchContext): AlertObstacle | null {
  const zoned = alert.rule === 'enters-buy-zone'
  const written = (zoned ? watch.zoneCurrency : alert.currency) ?? ''
  const quote = watch.quoteCurrency ?? ''
  if (zoned && !watch.hasZone) {
    return { code: 'no-zone', written, quote }
  }
  const compared = zoned || isPriceAlertRule(alert.rule)
  if (compared && written !== '' && quote !== '' && written !== quote) {
    return { code: zoned ? 'zone-currency' : 'currency', written, quote }
  }
  const code = alreadyPast(alert, watch)
  return code === null ? null : { code, written, quote }
}

// A crossing alert fires on the move across its level, so one written on the far side of the
// price waits for the price to come back first.
function alreadyPast(
  alert: AlertDoc,
  watch: WatchContext,
): 'already-below' | 'already-above' | null {
  const price = watch.quotePrice
  if (alert.threshold === null || price === null || !alert.active) {
    return null
  }
  if (alert.rule === 'crosses-below' && price < alert.threshold) {
    return 'already-below'
  }
  return alert.rule === 'crosses-above' && price > alert.threshold ? 'already-above' : null
}

const OBSTACLE_TEXT: Record<AlertObstacle['code'], (obstacle: AlertObstacle) => string> = {
  'no-zone': () => NO_ZONE_TO_WATCH,
  'zone-currency': ({ written, quote }) =>
    t(
      'The zone is written in {written} and the latest price is in {quote}, so this alert cannot fire.',
      { written, quote },
    ),
  currency: ({ written, quote }) =>
    t('This alert is written in {written} and the latest price is in {quote}, so it cannot fire.', {
      written,
      quote,
    }),
  'already-below': () =>
    t(
      'The price is already below this level. The alert fires the next time the price rises above it and falls back below.',
    ),
  'already-above': () =>
    t(
      'The price is already above this level. The alert fires the next time the price falls below it and rises back above.',
    ),
}

export function alertBlockedBecause(alert: AlertDoc, watch: WatchContext): string | null {
  const obstacle = alertObstacle(alert, watch)
  return obstacle === null ? null : OBSTACLE_TEXT[obstacle.code](obstacle)
}

export function zoneAlertLive(alerts: readonly AlertDoc[], watch: WatchContext): boolean {
  if (!watch.hasSymbol) {
    return false
  }
  return alerts.some(
    (alert) =>
      alert.rule === 'enters-buy-zone' &&
      alert.active &&
      alertBlockedBecause(alert, watch) === null,
  )
}

export function duplicateAlert(noun: string): string {
  return t('That alert is already on this {noun}.', { noun })
}

export function duplicateOf(existing: readonly AlertDoc[], candidate: AlertRuleInput): boolean {
  return existing.some(
    (alert) =>
      alert.rule === candidate.rule &&
      alert.threshold === candidate.threshold &&
      alert.currency === candidate.currency,
  )
}
