import type { CategoryTotal } from './networth'
import type { HoldingKind } from './types'

/** The categories charts and targets share. A kind is always in the same one. */
export const CATEGORY_KINDS = {
  equities: ['stock', 'etf', 'fund'],
  property: ['real-estate'],
  bonds: ['bond'],
  gold: ['gold'],
  cash: ['cash'],
  crypto: ['crypto'],
  other: ['other'],
} as const satisfies Record<string, readonly HoldingKind[]>

export type CategoryKey = keyof typeof CATEGORY_KINDS

export const CATEGORY_KEYS = Object.keys(CATEGORY_KINDS) as readonly CategoryKey[]

/** The share of everything owned that the member wants in each category, in percent. */
export type AllocationTargets = Readonly<Partial<Record<CategoryKey, number>>>

const WHOLE = 100

// Thirds are typed as 33.33, so three of them may miss the whole by this much.
const ROUNDING = 0.05

export const sumOfTargets = (targets: AllocationTargets): number =>
  Number(
    Object.values(targets)
      .reduce((sum, share) => sum + share, 0)
      .toFixed(2),
  )

export const targetsAddUp = (targets: AllocationTargets): boolean =>
  Math.abs(sumOfTargets(targets) - WHOLE) <= ROUNDING

const isShare = (value: unknown): value is number =>
  typeof value === 'number' && value > 0 && value <= WHOLE

const isTargets = (value: unknown): value is AllocationTargets =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.entries(value).every(
    ([key, share]) => (CATEGORY_KEYS as readonly string[]).includes(key) && isShare(share),
  ) &&
  targetsAddUp(value)

/** The targets a member has set, or null when there are none that can be used. */
export const readTargets = (value: unknown): AllocationTargets | null =>
  isTargets(value) ? value : null

export interface TargetRow {
  readonly key: CategoryKey
  /** What the category holds now, in the base currency. */
  readonly value: number
  /** What it holds now, in percent of everything owned. */
  readonly share: number
  readonly target: number
  /** Percentage points above the target, or below it when negative. */
  readonly points: number
  /** The same distance as an amount in the base currency. */
  readonly amount: number
}

export const categoryValue = (
  byKind: readonly Pick<CategoryTotal, 'kind' | 'value'>[],
  key: CategoryKey,
): number =>
  byKind
    .filter(({ kind }) => (CATEGORY_KINDS[key] as readonly HoldingKind[]).includes(kind))
    .reduce((sum, { value }) => sum + value, 0)

/**
 * How far each category is from its target. A category held without a target counts as a target of
 * zero. Null when nothing owned has a value, since there is nothing to take a share of.
 */
export const distanceFromTargets = (
  byKind: readonly Pick<CategoryTotal, 'kind' | 'value'>[],
  targets: AllocationTargets,
): readonly TargetRow[] | null => {
  const values = CATEGORY_KEYS.map((key) => ({ key, value: categoryValue(byKind, key) }))
  const total = values.reduce((sum, { value }) => sum + value, 0)
  if (total <= 0) {
    return null
  }
  return values
    .map(({ key, value }) => {
      const target = targets[key] ?? 0
      const share = (value / total) * WHOLE
      return {
        key,
        value,
        share,
        target,
        points: share - target,
        amount: value - (total * target) / WHOLE,
      }
    })
    .filter(({ value, target }) => value > 0 || target > 0)
    .sort((left, right) => right.target - left.target || right.value - left.value)
}
