import { type AccessAfterChange, passwordProblem, SHORT_PASSWORD_MESSAGE } from '@portfolio/shared'
import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from 'payload'
import { authedByKey } from '../access/apiKey'
import type { User } from '../payload-types'
import { currentPasswordOf, provenHash, signInAgain } from './currentPassword'
import {
  BAD_REQUEST,
  CONFLICT,
  FORBIDDEN,
  NOT_ALLOWED,
  NOT_SIGNED_IN,
  UNAUTHORIZED,
} from './mintKey'
import { ACCESS_AFTER_CHANGE, CHANGING_PASSWORD, CHECKED_HASH } from './passwordContext'
import { endPhoneAlerts } from './pushDevice'
import { revokeAccess } from './revokeAccess'
import { hasFreshSocialSession } from './socialIdentities'

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const

const answer = (body: unknown, status: number): Response =>
  Response.json(body, { headers: NO_STORE, status })

const refusal = (message: string, status: number): Response =>
  answer({ errors: [{ message }] }, status)

// Only the person, signed in with a session, may act on their own credentials or membership: a
// key, an agent or a suspended account is refused before the password is even looked at.
const signedInRefusal = (req: PayloadRequest): Response | null => {
  const holder = req.user
  if (holder === null || holder === undefined || holder.collection !== 'users') {
    return refusal(NOT_SIGNED_IN, UNAUTHORIZED)
  }
  if (authedByKey(holder) || holder.status !== 'active' || holder.role === 'agent') {
    return refusal(NOT_ALLOWED, FORBIDDEN)
  }
  return null
}

interface PasswordChange {
  readonly currentPassword: string
  readonly newPassword: string
  readonly disconnect: boolean
}

const DISCONNECTED_UNFINISHED_MESSAGE =
  'Your assistants and API keys were disconnected, but the change did not finish. Sign in again: if the new password is refused, the old one still works.'

// The patched payload refuses the write with this status when the hash it was checked against
// is no longer stored: a reset finished in between, and its password stands.
const DISCONNECTED_UNSAVED_MESSAGE =
  'Your assistants and API keys were disconnected, but the password was changed elsewhere after you entered the current one, so this change was not saved. Sign in with the newer password.'

const SERVER_ERROR = 500

const DISCONNECT_MISSING_MESSAGE =
  'Say whether to also disconnect assistants and API keys: send disconnect as true or false.'

// Disconnecting deletes keys, so it is never assumed: the caller says true or false.
const changeFrom = (data: unknown): PasswordChange | string => {
  const body = (data ?? {}) as { newPassword?: unknown; disconnect?: unknown }
  if (typeof body.newPassword !== 'string') {
    return SHORT_PASSWORD_MESSAGE
  }
  if (typeof body.disconnect !== 'boolean') {
    return DISCONNECT_MISSING_MESSAGE
  }
  return {
    currentPassword: currentPasswordOf(data),
    newPassword: body.newPassword,
    disconnect: body.disconnect,
  }
}

// Every session ends with the password, this one included; apps/web signs the member's own
// browser back in with the new password.
const changePassword: Endpoint = {
  path: '/change-password',
  method: 'post',
  handler: async (req) => {
    const refused = signedInRefusal(req)
    if (refused !== null || req.user === null) {
      return refused ?? refusal(NOT_SIGNED_IN, UNAUTHORIZED)
    }
    await addDataAndFileToRequest(req)
    const asked = changeFrom(req.data)
    if (typeof asked === 'string') {
      return refusal(asked, BAD_REQUEST)
    }
    const holder = req.user as User & { _sid?: unknown }
    const problem = passwordProblem(asked.newPassword, { email: holder.email, name: holder.name })
    if (problem !== null) {
      return refusal(problem, BAD_REQUEST)
    }
    let checked: string | null = null
    if (holder.hasPassword === false) {
      if (!hasFreshSocialSession(holder)) {
        return signInAgain('setting a password')
      }
      const row = (await req.payload.db.findOne({
        collection: 'users',
        req,
        where: { id: { equals: holder.id } },
      })) as { hash?: unknown } | null
      checked = typeof row?.hash === 'string' ? row.hash : null
    } else {
      const proven = await provenHash(req, holder, asked.currentPassword)
      if (proven instanceof Response) {
        return proven
      }
      checked = proven
    }
    // Access ends before the password changes, as in a reset: a failure in between leaves the
    // old password standing with fewer ways in, never a new password with the old keys.
    const access: AccessAfterChange = asked.disconnect ? await revokeAccess(req, holder.id) : 'kept'
    if (access === 'kept') {
      // The new password signs every phone out, and a signed-out phone shows no alerts.
      await endPhoneAlerts(req, holder.id)
    }
    try {
      await req.payload.update({
        collection: 'users',
        context: {
          [ACCESS_AFTER_CHANGE]: access,
          [CHANGING_PASSWORD]: true,
          ...(checked === null ? {} : { [CHECKED_HASH]: checked }),
        },
        data: {
          password: asked.newPassword,
          ...(holder.hasPassword === false ? { hasPassword: true } : {}),
        },
        id: holder.id,
        overrideAccess: true,
        req,
      })
    } catch (error) {
      if (access === 'kept') {
        throw error
      }
      if ((error as { status?: unknown }).status === CONFLICT) {
        return refusal(DISCONNECTED_UNSAVED_MESSAGE, CONFLICT)
      }
      req.payload.logger.error({
        msg: 'password change did not finish after access ended',
        err: error,
      })
      return refusal(DISCONNECTED_UNFINISHED_MESSAGE, SERVER_ERROR)
    }
    return answer({ ok: true, access }, 200)
  },
}

export {
  answer,
  changePassword,
  DISCONNECT_MISSING_MESSAGE,
  DISCONNECTED_UNFINISHED_MESSAGE,
  DISCONNECTED_UNSAVED_MESSAGE,
  refusal,
  signedInRefusal,
}
