import {
  type AllocationTargets,
  CATEGORY_KEYS,
  type CategoryKey,
  sumOfTargets,
  targetsAddUp,
} from '@portfolio/shared'
import { CATEGORIES } from './categories'
import { formatNumber } from './formats'
import { type Draft, FieldProblem, type FormRead, numberOf, readForm } from './ledger-fields'

const TOO_HIGH = 'Use a share of 100% or less.'

/** What the form sends for `allocationTargets`: a category left empty or at zero has none. */
export function targetsIn(form: FormData): FormRead<AllocationTargets> {
  const read = readForm(() => {
    const shares: Partial<Record<CategoryKey, number>> = {}
    for (const key of CATEGORY_KEYS) {
      const share = numberOf(form, key) ?? 0
      if (share < 0 || share > 100) {
        throw new FieldProblem(key, share < 0 ? 'Use a share of zero or more.' : TOO_HIGH)
      }
      if (share > 0) {
        shares[key] = share
      }
    }
    return shares
  })
  if (!read.ok || targetsAddUp(read.value)) {
    return read
  }
  const sum = formatNumber(sumOfTargets(read.value), 2).replace(/\.?0+$/u, '')
  return {
    ok: false,
    failure: { message: `The shares add up to ${sum}%. Make them add up to 100%.`, fields: {} },
  }
}

export function targetsDraft(targets: AllocationTargets | null): Draft {
  return Object.fromEntries(CATEGORY_KEYS.map((key) => [key, String(targets?.[key] ?? '')]))
}

const LABELS = new Map(CATEGORIES.map(({ key, label }) => [key, label]))

export const categoryLabel = (key: CategoryKey): string => LABELS.get(key) ?? key
