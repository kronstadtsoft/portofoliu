import { isPriceAlertRule } from '@portfolio/shared'
import type { AlertDoc, AlertRuleInput } from './alerts'

export interface WatchContext {
  readonly hasSymbol: boolean
  readonly quoteCurrency: string | null
  readonly quotePrice: number | null
  readonly hasZone: boolean
  readonly zoneCurrency: string | null
}

export const NO_ZONE_TO_WATCH =
  'There is no buy zone on this note, so this alert has nothing to compare a price against.'

function zoneBlockedBecause(watch: WatchContext): string | null {
  if (!watch.hasZone) {
    return NO_ZONE_TO_WATCH
  }
  const zone = watch.zoneCurrency
  const quote = watch.quoteCurrency
  if (zone === null || quote === null || zone === quote) {
    return null
  }
  return `The zone is written in ${zone} and the latest price is in ${quote}, so this alert cannot fire.`
}

export function alertBlockedBecause(alert: AlertDoc, watch: WatchContext): string | null {
  if (alert.rule === 'enters-buy-zone') {
    return zoneBlockedBecause(watch)
  }
  const written = alert.currency
  const quote = watch.quoteCurrency
  if (!isPriceAlertRule(alert.rule) || written === '' || quote === null || written === quote) {
    return alreadyPastBecause(alert, watch)
  }
  return `This alert is written in ${written} and the latest price is in ${quote}, so it cannot fire.`
}

// A crossing alert fires on the move across its level, so one written on the far side of the
// price waits for the price to come back first.
function alreadyPastBecause(alert: AlertDoc, watch: WatchContext): string | null {
  const price = watch.quotePrice
  if (alert.threshold === null || price === null || !alert.active) {
    return null
  }
  if (alert.rule === 'crosses-below' && price < alert.threshold) {
    return 'The price is already below this level. The alert fires the next time the price rises above it and falls back below.'
  }
  if (alert.rule === 'crosses-above' && price > alert.threshold) {
    return 'The price is already above this level. The alert fires the next time the price falls below it and rises back above.'
  }
  return null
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
  return `That alert is already on this ${noun}.`
}

export function duplicateOf(existing: readonly AlertDoc[], candidate: AlertRuleInput): boolean {
  return existing.some(
    (alert) =>
      alert.rule === candidate.rule &&
      alert.threshold === candidate.threshold &&
      alert.currency === candidate.currency,
  )
}
