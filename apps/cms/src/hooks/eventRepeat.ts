import {
  asNonEmptyString,
  canonicalTimeZone,
  DEFAULT_USER_SETTINGS,
  dayIn,
  eventRepeatOf,
  nextRepeat,
} from '@portfolio/shared'
import type { CollectionAfterChangeHook, PayloadRequest } from 'payload'
import { findOwnRows, ownerIdOf } from '../fields/owner'
import type { Event as EventDoc } from '../payload-types'

/** Today where the member is: after midnight there, it can still be yesterday in UTC. */
const todayOf = async (req: PayloadRequest, owner: number): Promise<string> => {
  const [settings] = await findOwnRows(
    req,
    'user-settings',
    { owner: { equals: owner } },
    { timeZone: true },
  )
  return dayIn(
    new Date(),
    canonicalTimeZone(asNonEmptyString(settings?.['timeZone']) ?? '') ??
      DEFAULT_USER_SETTINGS.timeZone,
  )
}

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
  try {
    const from = doc.date.slice(0, 10)
    const day = nextRepeat(from, repeat, await todayOf(req, owner))
    // Marked done, not done and done again: the next one is there, whatever became of its title.
    const requestId = `repeat-${doc.id}-${from}`
    const same = await findOwnRows(
      req,
      'events',
      { and: [{ owner: { equals: owner } }, { requestId: { equals: requestId } }] },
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
          date: `${day}T00:00:00.000Z`,
          requestId,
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
