import { DELETE_DEPENDENTS, type DeleteSubject } from '@portfolio/shared'
import {
  APIError,
  type CollectionBeforeDeleteHook,
  Forbidden,
  type PayloadRequest,
  type Where,
} from 'payload'
import { tenantAccess } from '../access/tenant'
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
 * A holding can have more transactions than one invocation has D1 queries for, and Payload's
 * delete spends two on each. They have no hooks to run, so one statement takes them all, held to
 * the rows the caller could delete one by one.
 */
const deleteTransactions = async (req: PayloadRequest, where: Where): Promise<void> => {
  const reach = await tenantAccess.delete?.({ req })
  if (reach === undefined || reach === false) {
    throw new Forbidden(req.t)
  }
  await req.payload.db.deleteMany({
    collection: 'transactions',
    req,
    where: reach === true ? where : { and: [where, reach] },
  })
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
      if (collection === 'transactions') {
        await deleteTransactions(req, where(id))
        continue
      }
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
