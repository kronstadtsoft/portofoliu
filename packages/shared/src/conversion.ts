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
}

interface FxIndex {
  readonly rates: ReadonlyMap<string, NetWorthFxRate>
  readonly bridges: readonly CurrencyCode[]
}

const roundTo = (value: number, digits: number): number => {
  const scale = 10 ** digits

  return Math.round(value * scale) / scale
}

const pairKey = (base: CurrencyCode, quote: CurrencyCode): string => `${base}>${quote}`

const bridgeCandidates = (
  index: ReadonlyMap<string, NetWorthFxRate>,
  preferred: CurrencyCode,
): readonly CurrencyCode[] => {
  const others = new Set<CurrencyCode>()

  for (const rate of index.values()) {
    if (rate.base !== preferred) {
      others.add(rate.base)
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

      if (existing === undefined || existing.fetchedAt < rate.fetchedAt) {
        index.set(key, rate)
      }
    }
  }

  return { rates: index, bridges: bridgeCandidates(index, preferred) }
}

const triangulate = (
  from: CurrencyCode,
  to: CurrencyCode,
  index: FxIndex,
): Conversion | undefined => {
  for (const via of index.bridges) {
    const fromLeg = via === from || via === to ? undefined : index.rates.get(pairKey(via, from))
    const toLeg = fromLeg === undefined ? undefined : index.rates.get(pairKey(via, to))

    if (fromLeg !== undefined && toLeg !== undefined) {
      return {
        factor: toLeg.rate / fromLeg.rate,
        kind: 'cross',
        via,
        checkedAt: oldestOf([fromLeg.checkedAt, toLeg.checkedAt]),
      }
    }
  }

  return undefined
}

const resolveConversion = (
  from: CurrencyCode,
  to: CurrencyCode,
  index: FxIndex,
): Conversion | undefined => {
  if (from === to) {
    return { factor: 1, kind: 'none', via: null, checkedAt: null }
  }

  const direct = index.rates.get(pairKey(from, to))

  if (direct !== undefined) {
    return { factor: direct.rate, kind: 'direct', via: null, checkedAt: direct.checkedAt }
  }

  const inverse = index.rates.get(pairKey(to, from))

  if (inverse !== undefined) {
    return {
      factor: 1 / inverse.rate,
      kind: 'inverse',
      via: null,
      checkedAt: inverse.checkedAt,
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
export { buildFxIndex, fxBasisOf, pairKey, resolveConversion, roundTo }
