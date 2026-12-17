import { APIError, type CollectionBeforeDeleteHook, type Where } from 'payload'

type Subject = 'holding' | 'research'

const OTHER: Record<Subject, Subject> = { holding: 'research', research: 'holding' }

const CONFLICT = 409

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
 * What a holding or a research note takes with it. It runs before the delete because the
 * foreign keys on alerts, events and artifacts are `ON DELETE SET NULL`: after the row is gone
 * nothing points at it any more, and its alerts would be left watching nothing.
 *
 * - its price alerts;
 * - calendar entries that belong to it alone (one that also names the other kind of subject
 *   keeps that link and stays);
 * - for a note, the documents filed under it, through Payload so the stored files go too.
 *
 * Every delete runs as the caller (`overrideAccess: false`), so it can only reach rows the
 * caller could delete one by one. Stored daily totals are never touched: a snapshot keeps its
 * own copy of every figure.
 */
const removeDependents =
  (subject: Subject): CollectionBeforeDeleteHook =>
  async ({ id, req }) => {
    const ofSubject: Where = { [subject]: { equals: id } }
    const common = { depth: 0, overrideAccess: false, req } as const
    allDeleted(await req.payload.delete({ ...common, collection: 'alerts', where: ofSubject }))
    allDeleted(
      await req.payload.delete({
        ...common,
        collection: 'events',
        where: { and: [ofSubject, { [OTHER[subject]]: { exists: false } }] },
      }),
    )
    if (subject === 'research') {
      allDeleted(
        await req.payload.delete({
          ...common,
          collection: 'artifacts',
          where: { research: { equals: id } },
        }),
      )
    }
  }

export { removeDependents }
