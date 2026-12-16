import { type AccessAfterChange, normalisePassword, passwordProblem } from '@portfolio/shared'
import {
  APIError,
  type CollectionAfterOperationHook,
  type CollectionBeforeOperationHook,
  type CollectionBeforeValidateHook,
  type PayloadRequest,
} from 'payload'
import { sendNotice } from '../email/send'
import { passwordChangedEmail } from '../email/templates'
import type { User } from '../payload-types'
import { ACCESS_AFTER_RESET, RESETTING_PASSWORD } from './passwordContext'
import { NO_PAYLOAD_API_KEY, revokeAccess } from './revokeAccess'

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
  const problem = passwordProblem(password, { email: holder?.email, name: holder?.name })
  if (problem !== null) {
    throw new APIError(problem, BAD_REQUEST)
  }
  hookArgs.req.context[RESETTING_PASSWORD] = true
  return hookArgs.args
}

// A reset is what a member does after losing control of the membership, so it ends every way
// in: sessions, API keys and assistant connections alike. Payload writes this whole row back
// when the reset finishes, so what it must not keep is cleared on the row too.
const endAccessOnReset: CollectionBeforeValidateHook<User> = async ({ data, req }) => {
  if (req.context[RESETTING_PASSWORD] !== true || data === undefined) {
    return data
  }
  data.sessions = []
  Object.assign(data, NO_PAYLOAD_API_KEY)
  if (typeof data.id === 'number') {
    req.context[ACCESS_AFTER_RESET] = await revokeAccess(req, data.id)
  }
  return data
}

// Payload spreads this result into the reset's JSON answer, so `access` tells apps/web which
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

export {
  endAccessOnReset,
  guardResetPassword,
  normaliseIncomingPassword,
  noticeOfReset,
  requireStrongPassword,
}
