import {
  type Access,
  addDataAndFileToRequest,
  type CollectionAfterDeleteHook,
  type Endpoint,
} from 'payload'
import { isHuman, isOwner } from '../access/owner'
import { sendNotice } from '../email/send'
import { membershipDeletedEmail } from '../email/templates'
import type { User } from '../payload-types'
import { answer, refusal, signedInRefusal } from './changePassword'
import { currentPasswordOf, currentPasswordRefusal } from './currentPassword'
import { NOT_SIGNED_IN, UNAUTHORIZED } from './mintKey'

// Set only by the endpoint below, after the password matched. A plain `DELETE /api/users/:id`
// cannot carry it, so a member's own deletion always passes through the password.
const DELETING_MEMBERSHIP = 'deletingMembership'

const ownerOrConfirmedSelf: Access = ({ req }) => {
  if (isOwner(req.user)) {
    return true
  }
  return req.context[DELETING_MEMBERSHIP] === true && isHuman(req.user) && req.user !== null
    ? { id: { equals: req.user.id } }
    : false
}

const deleteMembership: Endpoint = {
  path: '/delete-membership',
  method: 'post',
  handler: async (req) => {
    const refused = signedInRefusal(req)
    if (refused !== null || req.user === null) {
      return refused ?? refusal(NOT_SIGNED_IN, UNAUTHORIZED)
    }
    await addDataAndFileToRequest(req)
    const holder = req.user
    const unproven = await currentPasswordRefusal(req, holder.id, currentPasswordOf(req.data))
    if (unproven !== null) {
      return unproven
    }
    req.context[DELETING_MEMBERSHIP] = true
    await req.payload.delete({ collection: 'users', id: holder.id, overrideAccess: false, req })
    return answer({ ok: true }, 200)
  },
}

// Sent after the erasure, so it can neither block nor undo it. An address that was never
// confirmed gets nothing: it never agreed to hear from us.
const farewell: CollectionAfterDeleteHook<User> = ({ doc, req }) => {
  if (doc._verified === true) {
    sendNotice(req, doc.email, membershipDeletedEmail())
  }
  return doc
}

export { deleteMembership, farewell, ownerOrConfirmedSelf }
