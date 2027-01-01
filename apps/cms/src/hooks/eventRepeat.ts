import { eventRepeatOf, nextRepeat } from '@portfolio/shared'
import type { CollectionAfterChangeHook } from 'payload'
import { findOwnRows, ownerIdOf } from '../fields/owner'
import type { Event as EventDoc } from '../payload-types'

/**
 * Marking a repeating entry done adds the next one. The entry is saved by then, so a next one that
 * cannot be added, such as over the limit of entries, is only logged.
 */
export const addNextRepeat: CollectionAfterChangeHook<EventDoc> = async ({
  doc,
  operation,
  previousDoc,
  req,
}) => {
  const repeat = eventRepeatOf(doc.repeats)
  const owner = ownerIdOf(doc.owner)
  if (
    operation !== 'update' ||
    repeat === null ||
    owner === null ||
    doc.done !== true ||
    previousDoc.done === true
  ) {
    return doc
  }
  const { title, type } = doc
  const day = nextRepeat(doc.date.slice(0, 10), repeat, new Date().toISOString().slice(0, 10))
  const date = `${day}T00:00:00.000Z`
  try {
    // Marked done, not done and done again: the next one is there already.
    const same = await findOwnRows(
      req,
      'events',
      {
        and: [
          { owner: { equals: owner } },
          { title: { equals: title } },
          { date: { equals: date } },
        ],
      },
      { title: true },
    )
    if (same.length === 0) {
      await req.payload.create({
        collection: 'events',
        data: {
          owner,
          title,
          type,
          notes: doc.notes ?? null,
          repeats: repeat,
          date,
          holding: ownerIdOf(doc.holding),
          research: ownerIdOf(doc.research),
          done: false,
        },
        depth: 0,
        overrideAccess: false,
        req,
      })
    }
  } catch (error) {
    req.payload.logger.error({
      msg: 'the next entry of a repeating event could not be added',
      err: error,
      eventId: doc.id,
    })
  }
  return doc
}
