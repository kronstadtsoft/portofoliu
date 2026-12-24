import {
  type AllocationTargets,
  CATEGORY_KEYS,
  type CategoryKey,
  type DecimalMark,
  parseDecimal,
  sumOfTargets,
  targetsAddUp,
} from '@portfolio/shared'
import { type DraftProblem, numberText, type SaveBody } from './drafts'

export type TargetsDraft = Readonly<Record<CategoryKey, string>>

export const targetsDraftOf = (
  targets: AllocationTargets | null | undefined,
  mark: DecimalMark,
): TargetsDraft =>
  Object.fromEntries(
    CATEGORY_KEYS.map((key) => [key, numberText(targets?.[key], mark)]),
  ) as TargetsDraft

export type TargetsRead = SaveBody | { readonly ok: false; readonly sum: number }

/** What a save sends, the fields that stop it, or the sum of shares that miss the whole. */
export function readTargetsDraft(draft: TargetsDraft, mark: DecimalMark): TargetsRead {
  const problems: Record<string, DraftProblem> = {}
  const shares: Partial<Record<CategoryKey, number>> = {}
  for (const key of CATEGORY_KEYS) {
    const entry = parseDecimal(draft[key], mark)
    if (entry.kind === 'invalid') {
      problems[key] = 'number'
    } else if (entry.kind === 'number' && entry.value < 0) {
      problems[key] = 'negative'
    } else if (entry.kind === 'number' && entry.value > 100) {
      problems[key] = 'over-100'
    } else if (entry.kind === 'number' && entry.value > 0) {
      shares[key] = entry.value
    }
  }
  if (Object.keys(problems).length > 0) {
    return { ok: false, problems }
  }
  return targetsAddUp(shares)
    ? { ok: true, body: { allocationTargets: shares } }
    : { ok: false, sum: sumOfTargets(shares) }
}
