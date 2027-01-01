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

const worthOf = (doc: Record<string, unknown>): string =>
  JSON.stringify([effectiveValuation(doc), asRecord(doc['intrinsicValue'])?.['currency'] ?? null])

/**
 * A reason explains one revision. A write that moves the value and sends no reason would otherwise
 * keep the last one, and the history would show it beside a change it says nothing about.
 */
const dropSpentReason: CollectionBeforeChangeHook = ({ data, originalDoc, operation, req }) => {
  const incoming = asRecord(data) ?? {}
  const original = asRecord(originalDoc) ?? {}
  // Payload fills `data` from the stored note, so only the request tells what was sent.
  const sent = asRecord(req.data)
  const revised = worthOf({ ...original, ...incoming }) !== worthOf(original)

  return operation === 'update' && sent !== null && sent['revisionReason'] === undefined && revised
    ? { ...incoming, revisionReason: null }
    : incoming
}

export { dropSpentReason, stampBuyZone }
