import { type AccessAfterChange, normalisePassword, passwordProblem } from '@portfolio/shared'
import {
  APIError,
  type CollectionAfterChangeHook,
  type CollectionAfterOperationHook,
  type CollectionBeforeChangeHook,
  type CollectionBeforeOperationHook,
  type CollectionBeforeValidateHook,
  type PayloadRequest,
} from 'payload'
import { sendNotice } from '../email/send'
import { passwordChangedEmail } from '../email/templates'
import type { User } from '../payload-types'
import { ACCESS_AFTER_CHANGE, ACCESS_AFTER_RESET, RESETTING_PASSWORD } from './passwordContext'
import { revokeAccess } from './revokeAccess'
import { accountSuspended } from './suspended'

const BAD_REQUEST = 400

const PASSWORD_OPERATIONS: ReadonlySet<string> = new Set([
  'create',
  'update',
  'login',
  'resetPassword',
])

// Before Payload reads the password: update and resetPassword capture it ahead of every
// collection hook, so a later hook could not change what gets hashed.
const normaliseIncomingPassword: CollectionBeforeOperationHook = ({ args, operation }) => {
  const { data } = args as { data?: { password?: unknown } }
  if (PASSWORD_OPERATIONS.has(operation) && typeof data?.password === 'string') {
    data.password = normalisePassword(data.password)
  }
  return args
}

const requireStrongPassword: CollectionBeforeValidateHook<User> = ({ data, originalDoc }) => {
  const password = (data as { password?: unknown } | undefined)?.password
  if (typeof password !== 'string') {
    return data
  }
  const problem = passwordProblem(password, {
    email: data?.email ?? originalDoc?.email,
    name: data?.name ?? originalDoc?.name,
  })
  if (problem !== null) {
    throw new APIError(problem, BAD_REQUEST)
  }
  return data
}

const resetHolder = (req: PayloadRequest, token: unknown): Promise<User | null> =>
  typeof token === 'string' && token !== ''
    ? (req.payload.db.findOne({
        collection: 'users',
        req,
        where: { resetPasswordToken: { equals: token } },
      }) as Promise<User | null>)
    : Promise.resolve(null)

// Payload's resetPassword hands the collection hooks the stored row without the new password,
// so the rule is applied here, against the address the link belongs to.
const guardResetPassword: CollectionBeforeOperationHook = async (hookArgs) => {
  if (hookArgs.operation !== 'resetPassword') {
    return hookArgs.args
  }
  const data = hookArgs.args.data as { password?: unknown; token?: unknown } | undefined
  const password = typeof data?.password === 'string' ? data.password : ''
  const holder = await resetHolder(hookArgs.req, data?.token)
  // Refused before anything is written: a reset would otherwise end the suspended member's keys
  // and set a password, and only the sign-in at its end would be refused.
  if (holder?.status === 'suspended') {
    throw accountSuspended()
  }
  const problem = passwordProblem(password, { email: holder?.email, name: holder?.name })
  if (problem !== null) {
    throw new APIError(problem, BAD_REQUEST)
  }
  hookArgs.req.context[RESETTING_PASSWORD] = true
  return hookArgs.args
}

// A reset is what a member does after losing control of the membership, so it ends every way
// in: API keys and assistant connections here, before the password is written, and sessions in
// the patched reset itself.
const endAccessOnReset: CollectionBeforeValidateHook<User> = async ({ data, req }) => {
  if (req.context[RESETTING_PASSWORD] !== true || data === undefined) {
    return data
  }
  if (typeof data.id === 'number') {
    req.context[ACCESS_AFTER_RESET] = await revokeAccess(req, data.id)
  }
  return data
}

// An afterOperation hook, not afterChange: the patched reset writes through db.updateOne, which
// runs no afterChange hooks, and runs this hook even when a step after the write fails. Payload
// spreads this result into the reset's JSON answer, so `access` tells apps/web which
// confirmation is true.
const noticeOfReset: CollectionAfterOperationHook = ({ operation, req, result }) => {
  if (operation !== 'resetPassword') {
    return result
  }
  const access: AccessAfterChange =
    req.context[ACCESS_AFTER_RESET] === 'keys-only' ? 'keys-only' : 'ended'
  const user = (result as unknown as { user?: User } | undefined)?.user
  if (user !== undefined) {
    sendNotice(req, user.email, passwordChangedEmail({ user, how: 'reset', access }))
  }
  return { ...result, access } as typeof result
}

const ACCESS_OUTCOMES: ReadonlySet<unknown> = new Set<AccessAfterChange>([
  'ended',
  'keys-only',
  'kept',
])

// Sent from the save rather than by change-password once it returns: the save can fail after the
// password is written, when the sessions are ended a second time, and the member must still hear.
const noticeOfChange: CollectionAfterChangeHook<User> = ({ doc, req }) => {
  const access = req.context[ACCESS_AFTER_CHANGE]
  if (ACCESS_OUTCOMES.has(access)) {
    sendNotice(
      req,
      doc.email,
      passwordChangedEmail({ user: doc, how: 'changed', access: access as AccessAfterChange }),
    )
  }
  return doc
}

const changesPassword = (data: Partial<User>): boolean =>
  typeof (data as { password?: unknown }).password === 'string' &&
  (data as { password: string }).password !== ''

const changesAddress = (data: Partial<User>, originalDoc: User | undefined): boolean =>
  data.email !== undefined &&
  (originalDoc === undefined ||
    data.email.trim().toLowerCase() !== originalDoc.email.trim().toLowerCase())

const becomesSuspended = (data: Partial<User>, originalDoc: User | undefined): boolean =>
  data.status === 'suspended' && originalDoc?.status !== 'suspended'

// A reset link is a way in that outlives the password it was sent under, so it ends in the same
// write as a new password, a new address and a suspension, whichever way that write was made.
const endResetLink: CollectionBeforeChangeHook<User> = ({ data, operation, originalDoc }) => {
  if (
    operation === 'update' &&
    (changesPassword(data) ||
      changesAddress(data, originalDoc) ||
      becomesSuspended(data, originalDoc))
  ) {
    return { ...data, resetPasswordToken: null, resetPasswordExpiration: null }
  }
  return data
}

export {
  endAccessOnReset,
  endResetLink,
  guardResetPassword,
  normaliseIncomingPassword,
  noticeOfChange,
  noticeOfReset,
  requireStrongPassword,
}
