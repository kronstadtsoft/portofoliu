import {
  type AllocationTargets,
  CATEGORY_KEYS,
  type CategoryKey,
  isDriftPoints,
  sumOfTargets,
  targetsAddUp,
} from '@portfolio/shared'
import { phrase, t } from '../i18n/text'
import { CATEGORIES } from './categories'
import { formatNumber } from './formats'
import {
  type Draft,
  FieldProblem,
  type FormRead,
  numberOf,
  readForm,
  textOf,
} from './ledger-fields'
import type { LedgerSettings } from './settings-fields'

const TOO_HIGH = phrase('Use a share of 100% or less.')

/** What the form asks for. A category left empty or at zero has no target. */
export function targetsIn(form: FormData): FormRead<{
  readonly allocationTargets: AllocationTargets
  readonly driftPoints: number | null
  readonly driftEmail: boolean
}> {
  const read = readForm(() => {
    const shares: Partial<Record<CategoryKey, number>> = {}
    for (const key of CATEGORY_KEYS) {
      const share = numberOf(form, key) ?? 0
      if (share < 0 || share > 100) {
        throw new FieldProblem(key, share < 0 ? t('Use a share of zero or more.') : TOO_HIGH)
      }
      if (share > 0) {
        shares[key] = share
      }
    }
    const driftPoints = numberOf(form, 'driftPoints')
    if (driftPoints !== null && !isDriftPoints(driftPoints)) {
      throw new FieldProblem('driftPoints', t('Use a whole number from 1 to 50.'))
    }
    const driftEmail = textOf(form, 'driftEmail') === 'true'
    if (driftEmail && driftPoints === null) {
      throw new FieldProblem(
        'driftPoints',
        t('Write a number of points too, or clear the box for the email.'),
      )
    }
    return { allocationTargets: shares, driftPoints, driftEmail }
  })
  if (!read.ok || targetsAddUp(read.value.allocationTargets)) {
    return read
  }
  const sum = formatNumber(sumOfTargets(read.value.allocationTargets), 2).replace(/\.?0+$/u, '')
  return {
    ok: false,
    failure: {
      message: t('The shares add up to {sum}%. Make them add up to 100%.', { sum }),
      fields: {},
    },
  }
}

export function targetsDraft({
  targets,
  driftPoints,
  driftEmail,
}: Pick<LedgerSettings, 'targets' | 'driftPoints' | 'driftEmail'>): Draft {
  return {
    ...Object.fromEntries(CATEGORY_KEYS.map((key) => [key, String(targets?.[key] ?? '')])),
    driftPoints: String(driftPoints ?? ''),
    driftEmail: driftEmail ? 'true' : '',
  }
}

const LABELS = new Map(CATEGORIES.map(({ key, label }) => [key, label]))

export const categoryLabel = (key: CategoryKey): string => LABELS.get(key) ?? key
