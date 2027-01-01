import { type CategoryKey, type CategoryTotal, categoryValue } from '@portfolio/shared'
import { phrase, said } from '../i18n/text'

/** The colour token every chart, legend and image paints a category with. */
export type CategoryToken = 'cat-1' | 'cat-2' | 'cat-3' | 'cat-4' | 'cat-5' | 'cat-6' | 'cat-7'

export interface Category {
  readonly key: CategoryKey
  readonly label: string
  readonly token: CategoryToken
}

/**
 * Seven categories, one colour each, in a fixed order. A holding kind always lands in the same
 * category, so a colour means the same thing for every member, on every screen and over time.
 */
export const CATEGORIES: readonly Category[] = [
  { key: 'equities', label: phrase('Stocks and funds'), token: 'cat-1' },
  { key: 'property', label: phrase('Property'), token: 'cat-4' },
  { key: 'bonds', label: phrase('Bonds'), token: 'cat-3' },
  { key: 'gold', label: phrase('Gold'), token: 'cat-2' },
  { key: 'cash', label: phrase('Cash'), token: 'cat-6' },
  { key: 'crypto', label: phrase('Crypto'), token: 'cat-7' },
  { key: 'other', label: phrase('Other'), token: 'cat-5' },
]

export const categoryColor = (token: CategoryToken): string => `var(--color-${token})`

export interface CategorySlice {
  readonly key: string
  readonly label: string
  readonly color: string
  readonly value: number
}

/** Folds per-kind totals into the categories, largest first, leaving debts out. */
export function categorySlices(
  byKind: readonly Pick<CategoryTotal, 'kind' | 'value'>[],
): readonly CategorySlice[] {
  return CATEGORIES.map((category) => ({
    key: category.key,
    label: said(category.label),
    color: categoryColor(category.token),
    value: categoryValue(byKind, category.key),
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
