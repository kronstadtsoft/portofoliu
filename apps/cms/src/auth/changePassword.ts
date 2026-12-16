import { type AccessAfterChange, passwordProblem, SHORT_PASSWORD_MESSAGE } from '@portfolio/shared'
import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from 'payload'
import { authedByKey } from '../access/apiKey'
import { sendNotice } from '../email/send'
import { passwordChangedEmail } from '../email/templates'
import { currentPasswordOf, currentPasswordRefusal } from './currentPassword'
import { BAD_REQUEST, FORBIDDEN, NOT_ALLOWED, NOT_SIGNED_IN, UNAUTHORIZED } from './mintKey'
import { CHANGING_PASSWORD } from './passwordContext'
import { revokeAccess } from './revokeAccess'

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

// Disconnecting is the default: only an explicit `false` keeps keys and connections.
const changeFrom = (data: unknown): PasswordChange | null => {
  const body = (data ?? {}) as { newPassword?: unknown; disconnect?: unknown }
  return typeof body.newPassword === 'string'
    ? {
        currentPassword: currentPasswordOf(data),
        newPassword: body.newPassword,
        disconnect: body.disconnect !== false,
      }
    : null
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
    if (asked === null) {
      return refusal(SHORT_PASSWORD_MESSAGE, BAD_REQUEST)
    }
    const holder = req.user
    const problem = passwordProblem(asked.newPassword, { email: holder.email, name: holder.name })
    if (problem !== null) {
      return refusal(problem, BAD_REQUEST)
    }
    const unproven = await currentPasswordRefusal(req, holder.id, asked.currentPassword)
    if (unproven !== null) {
      return unproven
    }
    // Access ends before the password changes, as in a reset: a failure in between leaves the
    // old password standing with fewer ways in, never a new password with the old keys.
    const access: AccessAfterChange = asked.disconnect ? await revokeAccess(req, holder.id) : 'kept'
    await req.payload.update({
      collection: 'users',
      context: { [CHANGING_PASSWORD]: true },
      data: { password: asked.newPassword },
      id: holder.id,
      overrideAccess: true,
      req,
    })
    sendNotice(req, holder.email, passwordChangedEmail({ user: holder, how: 'changed', access }))
    return answer({ ok: true, access }, 200)
  },
}

export { answer, changePassword, refusal, signedInRefusal }
