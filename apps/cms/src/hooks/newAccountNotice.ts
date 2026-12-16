import type { PayloadRequest } from 'payload'
import { newAccountHtml, newAccountSubject } from '../email/templates'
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
      where: { role: { equals: 'owner' } },
    })
    for (const recipient of owners.docs) {
      await req.payload.sendEmail({
        to: recipient.email,
        subject: newAccountSubject(member.email),
        html: newAccountHtml({ email: member.email, id: member.id, name: member.name ?? null }),
      })
    }
  } catch (error) {
    req.payload.logger.error({ msg: 'new-account notice failed', err: error, userId: member.id })
  }
}

export { notifyOwnersOfNewAccount }
