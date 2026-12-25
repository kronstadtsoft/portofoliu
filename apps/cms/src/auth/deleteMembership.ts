import { isSocialProvider } from '@portfolio/shared'
import {
  type Access,
  addDataAndFileToRequest,
  type CollectionAfterDeleteHook,
  type Endpoint,
} from 'payload'
import { isHuman, isOwner } from '../access/owner'
import { sendNotice } from '../email/send'
import { membershipDeletedEmail } from '../email/templates'
import { SYSTEM_ERASURE } from '../hooks/erasureLedger'
import type { User } from '../payload-types'
import { answer, refusal, signedInRefusal } from './changePassword'
import { currentPasswordOf, unprovenRefusal } from './currentPassword'
import { carriesFrontDoorSecret } from './frontDoor'
import { NOT_SIGNED_IN, UNAUTHORIZED } from './mintKey'
import { findUserIdByIdentity, readAppleRevocationTokens } from './socialIdentities'

// Set only by the endpoint below, after the password (or fresh social re-auth for passwordless
// accounts) matched. A plain `DELETE /api/users/:id` cannot carry it.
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
    const holder = req.user as User & { _sid?: unknown }
    const frontDoor = await carriesFrontDoorSecret(req.headers)
    const rawReauth = (
      req.data as { socialReauth?: { provider?: unknown; subject?: unknown } } | undefined
    )?.socialReauth
    let socialReauthVerified = false
    if (
      frontDoor &&
      rawReauth !== undefined &&
      isSocialProvider(rawReauth.provider) &&
      typeof rawReauth.subject === 'string' &&
      rawReauth.subject.trim() !== ''
    ) {
      const linkedId = await findUserIdByIdentity(
        req.payload,
        rawReauth.provider,
        rawReauth.subject.trim(),
      )
      socialReauthVerified = linkedId === holder.id
    }

    if (holder.hasPassword !== false || !socialReauthVerified) {
      const unproven = await unprovenRefusal(req, holder, {
        password: currentPasswordOf(req.data),
        before: 'deleting your membership',
      })
      if (unproven !== null) {
        return unproven
      }
    }

    const appleRevocationTokens = await readAppleRevocationTokens(
      req.payload,
      holder.id,
      holder.identities,
    )
    req.context[DELETING_MEMBERSHIP] = true
    await req.payload.delete({ collection: 'users', id: holder.id, overrideAccess: false, req })
    return answer(
      frontDoor && appleRevocationTokens.length > 0
        ? { ok: true, appleRevocationTokens }
        : { ok: true },
      200,
    )
  },
}

// Sent after the erasure, so it can neither block nor undo it. An address that was never
// confirmed gets nothing: it never agreed to hear from us. System erasures (erasure-ledger
// replay — after a restore or an incomplete prior erasure — and automatic retention purges)
// also stay silent so a replayed erasure never mails an already-erased member again.
const farewell: CollectionAfterDeleteHook<User> = ({ doc, req }) => {
  if (doc._verified === true && req.context?.[SYSTEM_ERASURE] !== true) {
    sendNotice(req, doc.email, membershipDeletedEmail())
  }
  return doc
}

export { deleteMembership, farewell, ownerOrConfirmedSelf }
