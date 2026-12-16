import { effectiveValuation } from '@portfolio/shared'
import type { CollectionBeforeChangeHook } from 'payload'

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const asNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

const edgesMoved = (next: Record<string, unknown>, held: Record<string, unknown> | null): boolean =>
  ['low', 'high', 'currency'].some((key) => (next[key] ?? null) !== (held?.[key] ?? null))

const NO_STAMP = { value: null, basis: null }

const stampBuyZone: CollectionBeforeChangeHook = ({ data, originalDoc }) => {
  const incoming = asRecord(data) ?? {}
  const original = asRecord(originalDoc) ?? {}
  const held = asRecord(original['buyZone'])
  const zone = { ...held, ...(asRecord(incoming['buyZone']) ?? {}) }
  const effective = effectiveValuation({ ...original, ...incoming })
  const bounded = asNumber(zone['low']) !== null || asNumber(zone['high']) !== null

  if (!bounded) {
    return { ...incoming, buyZone: { ...zone, derivedFromValue: NO_STAMP, stale: false } }
  }

  if (edgesMoved(zone, held)) {
    return {
      ...incoming,
      buyZone: { ...zone, derivedFromValue: effective ?? NO_STAMP, stale: false },
    }
  }

  const derived = asNumber(asRecord(zone['derivedFromValue'])?.['value'])
  const stale = effective === null ? derived !== null : effective.value !== derived

  return { ...incoming, buyZone: { ...zone, stale } }
}

export { stampBuyZone }
