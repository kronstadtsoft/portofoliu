import {
  buildFxIndex,
  type Conversion,
  type FxBasis,
  type FxIndex,
  fxBasisOf,
  type NetWorthFxRate,
  resolveConversion,
  roundTo,
} from './conversion'
import { ageInDays, ageInHours, ageInMinutes } from './time'
import {
  type CurrencyCode,
  type HoldingKind,
  type HoldingLifecycle,
  isLiabilityKind,
  type ValuationSource,
} from './types'

const MONEY_PRECISION = 2

const SHARE_PRECISION = 6

interface NetWorthMoney {
  readonly amount: number
  readonly currency: CurrencyCode
  readonly asOf: string | null
}

interface NetWorthHolding {
  readonly id: number
  readonly name: string
  readonly kind: HoldingKind
  readonly valuation: ValuationSource
  readonly accountId: number | null
  readonly symbol: string | null
  readonly quantity: number
  readonly unitMultiplier: number | null
  readonly manualValue: NetWorthMoney | null
  readonly closedAt: string | null
  readonly lifecycle: HoldingLifecycle
}

interface NetWorthPrice {
  readonly symbol: string
  readonly price: number
  readonly currency: CurrencyCode
  readonly fetchedAt: string
  readonly checkedAt: string
  readonly source: string | null
}

interface StalenessThresholds {
  readonly priceStaleAfterMinutes: number
  readonly fxStaleAfterHours: number
  readonly manualValueStaleAfterDays: number
}

type ValuationIssue =
  | 'missing-symbol'
  | 'missing-price'
  | 'stale-price'
  | 'missing-fx'
  | 'stale-fx'
  | 'missing-manual-value'
  | 'stale-manual-value'
  | 'undated-manual-value'
  | 'invalid-multiplier'
  | 'suspended'
  | 'delisted-unvalued'

const AGE_ISSUES = new Set<ValuationIssue>(['stale-price', 'stale-fx', 'stale-manual-value'])

interface HoldingValuation {
  readonly holdingId: number
  readonly name: string
  readonly kind: HoldingKind
  readonly valuation: ValuationSource
  readonly lifecycle: HoldingLifecycle
  readonly accountId: number | null
  readonly symbol: string | null
  readonly quantity: number
  readonly unitMultiplier: number
  readonly unitPrice: number | null
  readonly nativeCurrency: CurrencyCode | null
  readonly nativeValue: number | null
  readonly value: number | null
  readonly priceSource: string | null
  readonly pricedAt: string | null
  readonly priceCheckedAt: string | null
  readonly fxRate: number | null
  readonly fxBasis: FxBasis | null
  readonly issues: readonly ValuationIssue[]
  readonly stale: boolean
}

interface CategoryTotal {
  readonly kind: HoldingKind
  readonly value: number
  readonly share: number | null
}

interface NetWorthBreakdown {
  readonly baseCurrency: CurrencyCode
  readonly asOf: string
  readonly grossAssets: number
  readonly totalLiabilities: number
  readonly netWorth: number
  readonly byKind: readonly CategoryTotal[]
  readonly holdings: readonly HoldingValuation[]
  readonly valuedCount: number
  readonly unvaluedCount: number
  readonly staleCount: number
  readonly issues: readonly ValuationIssue[]
  readonly stale: boolean
}

interface NetWorthInput {
  readonly baseCurrency: CurrencyCode
  readonly holdings: readonly NetWorthHolding[]
  readonly prices: readonly NetWorthPrice[]
  readonly fxRates: readonly NetWorthFxRate[]
  readonly thresholds: StalenessThresholds
  readonly asOf: Date
}

interface NativeAmount {
  readonly amount: number
  readonly currency: CurrencyCode
}

const nativeAmountFor = (
  holding: NetWorthHolding,
  price: NetWorthPrice | undefined,
  issues: ValuationIssue[],
): NativeAmount | undefined => {
  if (holding.valuation === 'manual') {
    const { manualValue } = holding

    if (manualValue === null) {
      issues.push('missing-manual-value')

      return undefined
    }

    return { amount: manualValue.amount, currency: manualValue.currency }
  }

  if (holding.lifecycle === 'delisted') {
    issues.push('delisted-unvalued')

    return undefined
  }

  if (holding.symbol === null || holding.symbol.trim() === '') {
    issues.push('missing-symbol')

    return undefined
  }

  if (price === undefined || !Number.isFinite(price.price) || price.price <= 0) {
    issues.push('missing-price')

    return undefined
  }

  const multiplier = holding.unitMultiplier ?? 1

  if (!Number.isFinite(multiplier) || multiplier <= 0) {
    issues.push('invalid-multiplier')

    return undefined
  }

  return { amount: price.price * holding.quantity * multiplier, currency: price.currency }
}

const collectAgeIssues = (
  holding: NetWorthHolding,
  price: NetWorthPrice | undefined,
  conversion: Conversion | undefined,
  input: NetWorthInput,
  issues: ValuationIssue[],
): void => {
  if (price !== undefined) {
    const age = ageInMinutes(price.checkedAt, input.asOf)

    if (age === undefined || age > input.thresholds.priceStaleAfterMinutes) {
      issues.push('stale-price')
    }
  }

  const { manualValue } = holding

  if (holding.valuation === 'manual' && manualValue !== null) {
    const age = manualValue.asOf === null ? undefined : ageInDays(manualValue.asOf, input.asOf)

    if (manualValue.asOf === null) {
      issues.push('undated-manual-value')
    } else if (age === undefined || age > input.thresholds.manualValueStaleAfterDays) {
      issues.push('stale-manual-value')
    }
  }

  const ratesCheckedAt = conversion?.checkedAt ?? null

  if (ratesCheckedAt !== null) {
    const age = ageInHours(ratesCheckedAt, input.asOf)

    if (age === undefined || age > input.thresholds.fxStaleAfterHours) {
      issues.push('stale-fx')
    }
  }
}

const valueHolding = (
  holding: NetWorthHolding,
  prices: ReadonlyMap<string, NetWorthPrice>,
  fxIndex: FxIndex,
  input: NetWorthInput,
): HoldingValuation => {
  const issues: ValuationIssue[] = []
  const stored =
    holding.valuation === 'manual' || holding.symbol === null
      ? undefined
      : prices.get(holding.symbol)
  const validStoredPrice =
    stored !== undefined && Number.isFinite(stored.price) && stored.price > 0 ? stored : undefined
  const native = nativeAmountFor(holding, stored, issues)
  const price = holding.lifecycle === 'delisted' ? undefined : validStoredPrice
  const conversion =
    native === undefined
      ? undefined
      : resolveConversion(native.currency, input.baseCurrency, fxIndex)

  if (native !== undefined && conversion === undefined) {
    issues.push('missing-fx')
  }

  if (holding.lifecycle === 'suspended') {
    issues.push('suspended')
  }

  collectAgeIssues(holding, price, conversion, input, issues)

  const value =
    native === undefined || conversion === undefined
      ? null
      : roundTo(native.amount * conversion.factor, MONEY_PRECISION)

  return {
    holdingId: holding.id,
    name: holding.name,
    kind: holding.kind,
    valuation: holding.valuation,
    lifecycle: holding.lifecycle,
    accountId: holding.accountId,
    symbol: holding.symbol,
    quantity: holding.quantity,
    unitMultiplier: holding.unitMultiplier ?? 1,
    unitPrice: validStoredPrice?.price ?? null,
    nativeCurrency: native?.currency ?? null,
    nativeValue: native === undefined ? null : roundTo(native.amount, MONEY_PRECISION),
    value,
    priceSource: validStoredPrice?.source ?? null,
    pricedAt: validStoredPrice?.fetchedAt ?? null,
    priceCheckedAt: validStoredPrice?.checkedAt ?? null,
    fxRate: conversion === undefined ? null : conversion.factor,
    fxBasis: conversion === undefined ? null : fxBasisOf(conversion),
    issues,
    stale: issues.some((issue) => AGE_ISSUES.has(issue)),
  }
}

const totalOf = (valuations: readonly HoldingValuation[]): number =>
  roundTo(
    valuations.reduce((sum, valuation) => sum + (valuation.value ?? 0), 0),
    MONEY_PRECISION,
  )

const summarizeByKind = (
  valuations: readonly HoldingValuation[],
  grossAssets: number,
): readonly CategoryTotal[] => {
  const totals = new Map<HoldingKind, number>()

  for (const valuation of valuations) {
    if (valuation.value !== null) {
      totals.set(valuation.kind, (totals.get(valuation.kind) ?? 0) + valuation.value)
    }
  }

  const shareOf = (kind: HoldingKind, value: number): number | null => {
    if (isLiabilityKind(kind)) {
      return null
    }

    return grossAssets <= 0 ? 0 : roundTo(value / grossAssets, SHARE_PRECISION)
  }

  const rows = [...totals.entries()]
    .map(([kind, value]) => ({
      kind,
      value: roundTo(value, MONEY_PRECISION),
      share: shareOf(kind, value),
    }))
    .sort((left, right) => right.value - left.value)

  return [
    ...rows.filter((row) => !isLiabilityKind(row.kind)),
    ...rows.filter((row) => isLiabilityKind(row.kind)),
  ]
}

const computeNetWorth = (input: NetWorthInput): NetWorthBreakdown => {
  const prices = new Map(input.prices.map((price) => [price.symbol, price]))
  const fxIndex = buildFxIndex(input.fxRates, input.baseCurrency)
  const open = input.holdings.filter((holding) => holding.closedAt === null)
  const valuations = open.map((holding) => valueHolding(holding, prices, fxIndex, input))
  const owned = valuations.filter((valuation) => !isLiabilityKind(valuation.kind))
  const owed = valuations.filter((valuation) => isLiabilityKind(valuation.kind))
  const grossAssets = totalOf(owned)
  const totalLiabilities = totalOf(owed)
  const issues = [...new Set(valuations.flatMap((valuation) => valuation.issues))].sort()
  const staleCount = valuations.filter((valuation) => valuation.stale).length

  return {
    baseCurrency: input.baseCurrency,
    asOf: input.asOf.toISOString(),
    grossAssets,
    totalLiabilities,
    netWorth: roundTo(grossAssets - totalLiabilities, MONEY_PRECISION),
    byKind: summarizeByKind(valuations, grossAssets),
    holdings: valuations,
    valuedCount: valuations.filter((valuation) => valuation.value !== null).length,
    unvaluedCount: valuations.filter((valuation) => valuation.value === null).length,
    staleCount,
    issues,
    stale: staleCount > 0,
  }
}

export type {
  CategoryTotal,
  HoldingValuation,
  NetWorthBreakdown,
  NetWorthHolding,
  NetWorthInput,
  NetWorthMoney,
  NetWorthPrice,
  StalenessThresholds,
  ValuationIssue,
}

/** What leaves an open holding out of a total for a reason that is not the member's doing. */
const READ_GAPS: ReadonlySet<ValuationIssue> = new Set(['missing-price', 'missing-fx'])

/** Takes a stored breakdown too, whose rows may lack either field. */
const lacksReading = (holding: Partial<Pick<HoldingValuation, 'value' | 'issues'>>): boolean =>
  typeof holding.value !== 'number' &&
  holding.issues?.some((issue) => READ_GAPS.has(issue)) === true

export { computeNetWorth, lacksReading }
