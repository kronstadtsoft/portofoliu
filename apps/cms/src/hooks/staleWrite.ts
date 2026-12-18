import { CURRENT_UPDATED_AT, EXPECTED_UPDATED_AT_HEADER } from '@portfolio/shared'
import { APIError, type CollectionBeforeValidateHook, type PayloadRequest } from 'payload'
import { CONFLICT } from '../auth/mintKey'

const STALE_WRITE =
  'This was saved somewhere else after you opened it, so your changes were not saved.'

interface Stamped {
  readonly id?: unknown
  readonly updatedAt?: unknown
}

const storedStamp = (originalDoc: Stamped | undefined): string | null => {
  const stamp = originalDoc?.updatedAt
  return typeof stamp === 'string' ? stamp : null
}

// The header travels on the request, and hooks that write other rows during the same request
// (archiving an account closes its holdings, a new current policy demotes the old one) would
// otherwise be checked against it. Only the row the request names is the one the form edited.
const addressedRow = (req: PayloadRequest, slug: string, originalDoc: Stamped | undefined) =>
  req.routeParams?.['collection'] === slug &&
  originalDoc?.id !== undefined &&
  String(req.routeParams['id']) === String(originalDoc.id)

/**
 * Refuses an update made from a form opened before the row's last save. Only a caller that says
 * which version it edited is checked; the stored stamp comes back with the refusal so the
 * editor can keep the member's draft and let them save over the newer version on purpose.
 */
const refuseStaleWrite: CollectionBeforeValidateHook = ({
  collection,
  data,
  operation,
  originalDoc,
  req,
}) => {
  const expected = req.headers?.get(EXPECTED_UPDATED_AT_HEADER) ?? null
  const edited = originalDoc as Stamped | undefined
  if (operation !== 'update' || expected === null || !addressedRow(req, collection.slug, edited)) {
    return data
  }
  const stored = storedStamp(edited)
  if (stored !== null && stored !== expected) {
    throw new APIError(STALE_WRITE, CONFLICT, { [CURRENT_UPDATED_AT]: stored })
  }
  return data
}

export { refuseStaleWrite, STALE_WRITE }
