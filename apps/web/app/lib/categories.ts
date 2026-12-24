import { type HoldingKind, isLiabilityKind } from '@portfolio/shared'

/** The colour token every chart, legend and image paints a category with. */
export type CategoryToken = 'cat-1' | 'cat-2' | 'cat-3' | 'cat-4' | 'cat-5' | 'cat-6'

export interface Category {
  readonly key: string
  readonly label: string
  readonly token: CategoryToken
  readonly kinds: readonly HoldingKind[]
}

/**
 * Six categories, one colour each, in a fixed order. A holding kind always lands in the same
 * category, so a colour means the same thing for every member, on every screen and over time.
 */
export const CATEGORIES: readonly Category[] = [
  { key: 'equities', label: 'Stocks and funds', token: 'cat-1', kinds: ['stock', 'etf', 'fund'] },
  { key: 'property', label: 'Property', token: 'cat-4', kinds: ['real-estate'] },
  { key: 'bonds', label: 'Bonds', token: 'cat-3', kinds: ['bond'] },
  { key: 'gold', label: 'Gold', token: 'cat-2', kinds: ['gold'] },
  { key: 'cash', label: 'Cash', token: 'cat-6', kinds: ['cash'] },
  { key: 'other', label: 'Crypto and other', token: 'cat-5', kinds: ['crypto', 'other'] },
]

export const categoryColor = (token: CategoryToken): string => `var(--color-${token})`

export interface CategorySlice {
  readonly key: string
  readonly label: string
  readonly color: string
  readonly value: number
}

/** Folds per-kind totals into the six categories, largest first, leaving debts out. */
export function categorySlices(
  byKind: readonly { readonly kind: HoldingKind; readonly value: number }[],
): readonly CategorySlice[] {
  return CATEGORIES.map((category) => ({
    key: category.key,
    label: category.label,
    color: categoryColor(category.token),
    value: byKind
      .filter((entry) => !isLiabilityKind(entry.kind) && category.kinds.includes(entry.kind))
      .reduce((sum, entry) => sum + entry.value, 0),
  }))
    .filter((slice) => slice.value > 0)
    .sort((left, right) => right.value - left.value)
}

/** The illustrative split the landing page and the share image draw: shares of 100. */
const ILLUSTRATION: readonly [key: string, share: number][] = [
  ['equities', 44],
  ['property', 32],
  ['gold', 14],
  ['cash', 10],
]

export const ILLUSTRATIVE_STRIP = ILLUSTRATION.flatMap(([key, share]) => {
  const category = CATEGORIES.find((entry) => entry.key === key)
  return category === undefined ? [] : [{ label: category.label, token: category.token, share }]
})
