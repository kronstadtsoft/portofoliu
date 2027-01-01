import {
  LEDGER_UPSIDE_BASES,
  type LedgerUpsideBasis,
  type NetWorthPrice,
  plainDecimal,
  type ValuationStamp,
} from '@portfolio/shared'
import { phrase } from '../i18n/text'
import { asFlag, asNumber, asRecord, asText } from './cms-json'
import { currencyOf, type Draft, numberOf, orNull, textOf } from './ledger-fields'

/** Said of an alert on the zone once the value behind the zone has changed. */
export const ZONE_STALE_ALERT = phrase(
  'The valuation has moved since this zone was written. The buy zone alert does not fire until the zone is written again.',
)

export interface BuyZone {
  readonly low: number | null
  readonly high: number | null
  readonly currency: string | null
  readonly rationaleNote: string | null
  readonly stamp: ValuationStamp | null
  readonly stale: boolean
}

export interface BuyZoneGap {
  readonly inside: boolean
  readonly pct: number
}

function readStamp(value: unknown): ValuationStamp | null {
  const stamp = asRecord(value)
  const amount = asNumber(stamp?.['value'])
  if (amount === null) {
    return null
  }
  const basis = asText(stamp?.['basis'])
  return {
    value: amount,
    basis: LEDGER_UPSIDE_BASES.includes(basis as LedgerUpsideBasis)
      ? (basis as LedgerUpsideBasis)
      : 'point',
  }
}

export function readBuyZone(value: unknown): BuyZone | null {
  const zone = asRecord(value)
  const low = asNumber(zone?.['low'])
  const high = asNumber(zone?.['high'])
  if (zone === null || (low === null && high === null)) {
    return null
  }
  return {
    low,
    high,
    currency: asText(zone['currency']),
    rationaleNote: asText(zone['rationaleNote']),
    stamp: readStamp(zone['derivedFromValue']),
    stale: asFlag(zone['stale']),
  }
}

function nearestEdge(zone: BuyZone, price: number): number | null {
  if (zone.low !== null && price < zone.low) {
    return zone.low
  }
  return zone.high !== null && price > zone.high ? zone.high : null
}

export function buyZoneGap(
  price: NetWorthPrice | undefined,
  zone: BuyZone | null,
): BuyZoneGap | null {
  if (price === undefined || zone === null || zone.currency !== price.currency) {
    return null
  }
  const edge = nearestEdge(zone, price.price)
  if (edge === null) {
    return { inside: true, pct: 0 }
  }
  return edge <= 0 ? null : { inside: false, pct: ((edge - price.price) / edge) * 100 }
}

export function buyZoneOf(form: FormData): Record<string, unknown> {
  const low = numberOf(form, 'buyZone.low')
  const high = numberOf(form, 'buyZone.high')
  const bounded = low !== null || high !== null
  return {
    low,
    high,
    currency: bounded ? currencyOf(form, 'buyZone.currency') : null,
    rationaleNote: orNull(textOf(form, 'buyZone.rationaleNote')),
  }
}

export function buyZoneDraft(doc: Record<string, unknown>): Draft {
  const zone = asRecord(doc['buyZone'])
  const low = asNumber(zone?.['low'])
  const high = asNumber(zone?.['high'])
  return {
    'buyZone.low': low === null ? '' : plainDecimal(low),
    'buyZone.high': high === null ? '' : plainDecimal(high),
    'buyZone.currency': asText(zone?.['currency']) ?? '',
    'buyZone.rationaleNote': asText(zone?.['rationaleNote']) ?? '',
  }
}
