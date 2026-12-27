import { EXPOSURE_FIELDS, type ExposureField } from '@portfolio/shared'
import type { SaveBody } from './drafts'
import type { HoldingExposureData } from './types'

export type ExposureDraft = Record<ExposureField, string>

type Written = HoldingExposureData['written']

const writtenIn = (written: Written, field: ExposureField) =>
  written.find((one) => one.field === field)

export const exposureDraftOf = (written: Written): ExposureDraft => ({
  sectors: writtenIn(written, 'sectors')?.text ?? '',
  countries: writtenIn(written, 'countries')?.text ?? '',
})

/**
 * Both lists as they stand, or nothing when neither changed. The server reads them, since only it
 * knows the names of the countries. A list lent by another holding goes along as it was opened, so
 * that one left alone stays lent.
 */
export function exposureSave(
  draft: ExposureDraft,
  opened: ExposureDraft | null,
  written: Written,
): SaveBody {
  if (opened === null || EXPOSURE_FIELDS.every((field) => draft[field] === opened[field])) {
    return { ok: true, body: {} }
  }
  const lent = EXPOSURE_FIELDS.filter((field) => writtenIn(written, field)?.borrowed === true)
  return {
    ok: true,
    body: {
      ...draft,
      ...Object.fromEntries(lent.map((field) => [`lent-${field}`, opened[field]])),
    },
  }
}
