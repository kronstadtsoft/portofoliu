import { oldestOf } from './time'
import type { CurrencyCode } from './types'

interface NetWorthFxRate {
  readonly base: CurrencyCode
  readonly quote: CurrencyCode
  readonly rate: number
  readonly fetchedAt: string
  readonly checkedAt: string
}

type FxBasisKind = 'none' | 'direct' | 'inverse' | 'cross'

interface FxBasis {
  readonly kind: FxBasisKind
  readonly via: CurrencyCode | null
  readonly checkedAt: string | null
}

interface Conversion extends FxBasis {
  readonly factor: number
  readonly fetchedAt: string | null
}

interface FxIndex {
  readonly rates: ReadonlyMap<string, NetWorthFxRate>
  readonly bridges: readonly CurrencyCode[]
}

interface ResolvedLeg {
  readonly rate: number
  readonly inverted: boolean
  readonly fetchedAt: string
  readonly checkedAt: string
}

const PRICE_DIGITS = 2

const MOST_PRICE_DIGITS = 8

/**
 * How many decimals a price takes: two, or for one under a unit as many as show three figures of
 * it, so that 0.003 is not 0.00.
 */
const priceDigits = (price: number): number => {
  const size = Math.abs(price)
  if (size === 0 || size >= 1) {
    return PRICE_DIGITS
  }
  const figures = Math.min(MOST_PRICE_DIGITS, Math.ceil(-Math.log10(size)) + PRICE_DIGITS)
  const shown = Number(size.toFixed(figures))
  let digits = PRICE_DIGITS
  while (digits < figures && Number(shown.toFixed(digits)) !== shown) {
    digits += 1
  }
  return digits
}

const roundTo = (value: number, digits: number): number => {
  const scale = 10 ** digits

  return Math.round(value * scale) / scale
}

const pairKey = (base: CurrencyCode, quote: CurrencyCode): string => `${base}>${quote}`

const timestampMs = (instant: string): number => {
  const ms = Date.parse(instant)

  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms
}

const isNewerRate = (existing: NetWorthFxRate, candidate: NetWorthFxRate): boolean => {
  const existingFetched = timestampMs(existing.fetchedAt)
  const candidateFetched = timestampMs(candidate.fetchedAt)

  if (candidateFetched !== existingFetched) {
    return candidateFetched > existingFetched
  }

  return timestampMs(candidate.checkedAt) > timestampMs(existing.checkedAt)
}

const bridgeCandidates = (
  index: ReadonlyMap<string, NetWorthFxRate>,
  preferred: CurrencyCode,
): readonly CurrencyCode[] => {
  const others = new Set<CurrencyCode>()

  for (const rate of index.values()) {
    if (rate.base !== preferred) {
      others.add(rate.base)
    }

    if (rate.quote !== preferred) {
      others.add(rate.quote)
    }
  }

  return [preferred, ...[...others].sort()]
}

const buildFxIndex = (rates: readonly NetWorthFxRate[], preferred: CurrencyCode): FxIndex => {
  const index = new Map<string, NetWorthFxRate>()

  for (const rate of rates) {
    if (Number.isFinite(rate.rate) && rate.rate > 0) {
      const key = pairKey(rate.base, rate.quote)
      const existing = index.get(key)

      if (existing === undefined || isNewerRate(existing, rate)) {
        index.set(key, rate)
      }
    }
  }

  return { rates: index, bridges: bridgeCandidates(index, preferred) }
}

const resolveLeg = (
  from: CurrencyCode,
  to: CurrencyCode,
  rates: ReadonlyMap<string, NetWorthFxRate>,
): ResolvedLeg | undefined => {
  const direct = rates.get(pairKey(from, to))
  const inverse = rates.get(pairKey(to, from))

  if (direct !== undefined && inverse !== undefined) {
    return timestampMs(inverse.checkedAt) > timestampMs(direct.checkedAt)
      ? {
          rate: inverse.rate,
          inverted: true,
          fetchedAt: inverse.fetchedAt,
          checkedAt: inverse.checkedAt,
        }
      : {
          rate: direct.rate,
          inverted: false,
          fetchedAt: direct.fetchedAt,
          checkedAt: direct.checkedAt,
        }
  }

  if (direct !== undefined) {
    return {
      rate: direct.rate,
      inverted: false,
      fetchedAt: direct.fetchedAt,
      checkedAt: direct.checkedAt,
    }
  }

  if (inverse !== undefined) {
    return {
      rate: inverse.rate,
      inverted: true,
      fetchedAt: inverse.fetchedAt,
      checkedAt: inverse.checkedAt,
    }
  }

  return undefined
}

const combineLegs = (first: ResolvedLeg, second: ResolvedLeg): number => {
  if (!first.inverted && !second.inverted) {
    return first.rate * second.rate
  }

  if (first.inverted && !second.inverted) {
    return second.rate / first.rate
  }

  if (!first.inverted && second.inverted) {
    return first.rate / second.rate
  }

  return 1 / (first.rate * second.rate)
}

const triangulate = (
  from: CurrencyCode,
  to: CurrencyCode,
  index: FxIndex,
): Conversion | undefined => {
  let best: Conversion | undefined
  let bestCheckedMs = Number.NEGATIVE_INFINITY

  for (const via of index.bridges) {
    if (via !== from && via !== to) {
      const fromLeg = resolveLeg(from, via, index.rates)
      const toLeg = fromLeg === undefined ? undefined : resolveLeg(via, to, index.rates)

      if (fromLeg !== undefined && toLeg !== undefined) {
        const checkedAt = oldestOf([fromLeg.checkedAt, toLeg.checkedAt])
        const fetchedAt = oldestOf([fromLeg.fetchedAt, toLeg.fetchedAt])
        const checkedMs = checkedAt === null ? Number.NEGATIVE_INFINITY : timestampMs(checkedAt)

        if (best === undefined || checkedMs > bestCheckedMs) {
          best = {
            factor: combineLegs(fromLeg, toLeg),
            kind: 'cross',
            via,
            fetchedAt,
            checkedAt,
          }
          bestCheckedMs = checkedMs
        }
      }
    }
  }

  return best
}

const resolveConversion = (
  from: CurrencyCode,
  to: CurrencyCode,
  index: FxIndex,
): Conversion | undefined => {
  if (from === to) {
    return { factor: 1, kind: 'none', via: null, fetchedAt: null, checkedAt: null }
  }

  const leg = resolveLeg(from, to, index.rates)

  if (leg !== undefined) {
    return leg.inverted
      ? {
          factor: 1 / leg.rate,
          kind: 'inverse',
          via: null,
          fetchedAt: leg.fetchedAt,
          checkedAt: leg.checkedAt,
        }
      : {
          factor: leg.rate,
          kind: 'direct',
          via: null,
          fetchedAt: leg.fetchedAt,
          checkedAt: leg.checkedAt,
        }
  }

  return triangulate(from, to, index)
}

const fxBasisOf = (conversion: Conversion): FxBasis => ({
  kind: conversion.kind,
  via: conversion.via,
  checkedAt: conversion.checkedAt,
})

export type { Conversion, FxBasis, FxBasisKind, FxIndex, NetWorthFxRate }
export { buildFxIndex, fxBasisOf, pairKey, priceDigits, resolveConversion, roundTo }
