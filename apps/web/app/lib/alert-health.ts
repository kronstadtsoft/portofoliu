import { isPriceAlertRule } from '@portfolio/shared'
import type { AlertDoc, AlertRuleInput } from './alerts'

export interface WatchContext {
  readonly hasSymbol: boolean
  readonly quoteCurrency: string | null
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
    return null
  }
  return `This alert is written in ${written} and the latest price is in ${quote}, so it cannot fire.`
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
