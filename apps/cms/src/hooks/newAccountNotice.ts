import type { CollectionAfterChangeHook, PayloadRequest } from 'payload'
import { COMPLETING_SIGNUP } from '../auth/passwordContext'
import { sendEmail } from '../email/send'
import { newAccountEmail } from '../email/templates'
import type { User } from '../payload-types'

const OWNER_LOOKUP_LIMIT = 10

// Sent from the one place a new account comes into use — the signup link — so a later
// reactivation or an owner-created account sends nothing. A failure is logged and never
// undoes the signup.
const notifyOwnersOfNewAccount = async (req: PayloadRequest, member: User): Promise<void> => {
  try {
    const owners = await req.payload.find({
      collection: 'users',
      depth: 0,
      limit: OWNER_LOOKUP_LIMIT,
      overrideAccess: true,
      req,
      select: { email: true },
      where: {
        and: [{ role: { equals: 'owner' } }, { status: { equals: 'active' } }],
      },
    })
    for (const recipient of owners.docs) {
      await sendEmail(
        req,
        recipient.email,
        newAccountEmail({ email: member.email, id: member.id, name: member.name ?? null }),
      )
    }
  } catch (error) {
    req.payload.logger.error({ msg: 'new-account notice failed', err: error, userId: member.id })
  }
}

// Runs inside the signup link's save, so the owners hear of the account even when that save
// fails after the row is written, at the second sign-out.
const announceNewAccount: CollectionAfterChangeHook<User> = async ({ doc, req }) => {
  if (req.context[COMPLETING_SIGNUP] === true && doc.status === 'active') {
    await notifyOwnersOfNewAccount(req, doc)
  }
  return doc
}

export { announceNewAccount }
