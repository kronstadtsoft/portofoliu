import { DELETE_DEPENDENTS, type DeleteSubject } from '@portfolio/shared'
import { APIError, type CollectionBeforeDeleteHook } from 'payload'
import { CONFLICT } from '../auth/mintKey'

// Payload's delete by query reports a row it could not delete in `errors` and returns normally.
// Going on would leave an alert watching nothing, or a document the member was told is gone.
const allDeleted = ({ errors }: { readonly errors: readonly unknown[] }): void => {
  if (errors.length > 0) {
    throw new APIError(
      'Not deleted: something attached to it could not be removed. Try again in a moment.',
      CONFLICT,
      null,
      true,
    )
  }
}

/**
 * What a holding or a research note takes with it, as `DELETE_DEPENDENTS` lists it. It runs
 * before the delete because the foreign keys on alerts, events and artifacts are
 * `ON DELETE SET NULL`: after the row is gone nothing points at it any more, and its alerts
 * would be left watching nothing. A note's documents go through Payload so the stored files go
 * too.
 *
 * Every delete runs as the caller (`overrideAccess: false`), so it can only reach rows the
 * caller could delete one by one. Stored daily totals are never touched: a snapshot keeps its
 * own copy of every figure.
 */
const removeDependents =
  (subject: DeleteSubject): CollectionBeforeDeleteHook =>
  async ({ id, req }) => {
    // One after another, stored files last: a refusal then stops before anything after it goes.
    for (const { collection, where } of DELETE_DEPENDENTS[subject]) {
      allDeleted(
        await req.payload.delete({
          collection,
          depth: 0,
          overrideAccess: false,
          req,
          where: where(id),
        }),
      )
    }
  }

export { removeDependents }
