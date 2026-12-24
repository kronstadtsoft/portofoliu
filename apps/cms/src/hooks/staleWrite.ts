import { CURRENT_UPDATED_AT, EXPECTED_UPDATED_AT_HEADER } from '@portfolio/shared'
import { APIError, type CollectionBeforeValidateHook, type PayloadRequest } from 'payload'
import { CONFLICT } from '../auth/mintKey'

const STALE_WRITE =
  'This was saved somewhere else after you opened it, so your changes were not saved.'

interface Stamped {
  readonly id?: unknown
  readonly updatedAt?: unknown
}

// Read by the patched Payload update, which writes the new stamp only over the expected one and
// so lets one of two saves from the same version through even when both passed the check below.
const STALE_WRITE_CLAIM = 'staleWriteClaim'

const refusal = (current: string | null): APIError =>
  new APIError(STALE_WRITE, CONFLICT, current === null ? null : { [CURRENT_UPDATED_AT]: current })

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

/** Lets the next update of a row through only while the row still carries this stamp. */
const claimVersion = (
  req: PayloadRequest,
  collection: string,
  id: unknown,
  expected: string,
): void => {
  req.context[STALE_WRITE_CLAIM] = { collection, id, expected, refusal }
}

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
    throw refusal(stored)
  }
  claimVersion(req, collection.slug, edited?.id, expected)
  return data
}

export { claimVersion, refuseStaleWrite, STALE_WRITE }
