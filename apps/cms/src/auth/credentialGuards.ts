import {
  type AfterErrorHook,
  APIError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeOperationHook,
  type CollectionBeforeValidateHook,
  LockedAuth,
  type PayloadRequest,
} from 'payload'
import { isOwner } from '../access/owner'
import type { User } from '../payload-types'
import { carriesFrontDoorSecret } from './frontDoor'
import { CHANGING_PASSWORD, RESETTING_PASSWORD } from './passwordContext'
import { PUBLIC_REFUSAL_MESSAGE } from './publicApi'

const UNVERIFIED_RESET_MESSAGE =
  'Confirm your email address first, using the link in the message we sent when you signed up. ' +
  'A password can be reset only on a confirmed account.'

const EMAIL_CHANGE_MESSAGE =
  'Only the owner of this deployment can change the email address of an account.'

const PASSWORD_PATCH_MESSAGE =
  'A password is changed through POST /api/users/change-password, which asks for the current ' +
  'one, or reset from the emailed link.'

// Payload's resetPassword signs the holder in when it is done. A signup that never confirmed
// its address would get in through it, past the confirmation, provisioning, the member cap and
// the owners' notice, so the reset is refused until the address is confirmed. Payload hands this
// hook the stored row with `_verified` coerced to a boolean.
const refuseUnverifiedReset: CollectionBeforeValidateHook<User> = ({ data, req }) => {
  if (req.context[RESETTING_PASSWORD] === true && data !== undefined && data._verified !== true) {
    throw new APIError(UNVERIFIED_RESET_MESSAGE, 403)
  }
  return data
}

const sameAddress = (left: unknown, right: unknown): boolean =>
  typeof left === 'string' &&
  typeof right === 'string' &&
  left.trim().toLowerCase() === right.trim().toLowerCase()

const changesPasswordOutsideItsFlow = (data: Partial<User>, req: PayloadRequest): boolean =>
  typeof data.password === 'string' &&
  data.password !== '' &&
  req.context[RESETTING_PASSWORD] !== true &&
  req.context[CHANGING_PASSWORD] !== true

// Only the owner edits a login's credentials through the collection. A member's address is what
// recovery mail goes to, and a password set by a plain PATCH would need no current password,
// so a stolen session could take the account over for good.
const refuseMemberCredentialWrites: CollectionBeforeChangeHook<User> = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update' || req.user === null || isOwner(req.user)) {
    return data
  }
  if (data.email !== undefined && !sameAddress(data.email, originalDoc?.email)) {
    throw new APIError(EMAIL_CHANGE_MESSAGE, 403)
  }
  if (changesPasswordOutsideItsFlow(data, req)) {
    throw new APIError(PASSWORD_PATCH_MESSAGE, 403)
  }
  return data
}

const FRONT_DOOR_OPERATIONS: ReadonlySet<string> = new Set(['forgotPassword', 'resetPassword'])

// Defence in depth behind middleware.ts: account recovery over HTTP is served only to apps/web,
// which proves itself with the front-door secret. The Local API (`payloadAPI === 'local'`) is
// this worker's own code and is left alone.
const requireFrontDoorForRecovery: CollectionBeforeOperationHook = async (hookArgs) => {
  if (!FRONT_DOOR_OPERATIONS.has(hookArgs.operation)) {
    return hookArgs.args
  }
  const { req } = hookArgs
  if (req.payloadAPI !== 'REST' || (await carriesFrontDoorSecret(req.headers))) {
    return hookArgs.args
  }
  throw new APIError(PUBLIC_REFUSAL_MESSAGE, 403)
}

const GENERIC_LOGIN_ERROR = 'The email or password provided is incorrect.'

const UNAUTHORIZED = 401

// Direct POST /api/users/login on the public CMS origin must not distinguish locked accounts from
// wrong credentials (which otherwise reveals whether an address is registered after 5 attempts).
const maskLockedLoginError: AfterErrorHook = ({ error, req }) => {
  if (!(error instanceof LockedAuth)) {
    return
  }
  const path =
    typeof req.url === 'string'
      ? new URL(req.url, 'https://cms.invalid').pathname.toLowerCase()
      : ''
  if (!path.endsWith('/users/login')) {
    return
  }
  return {
    response: { errors: [{ message: GENERIC_LOGIN_ERROR }] },
    status: UNAUTHORIZED,
  }
}

export {
  EMAIL_CHANGE_MESSAGE,
  GENERIC_LOGIN_ERROR,
  maskLockedLoginError,
  PASSWORD_PATCH_MESSAGE,
  refuseMemberCredentialWrites,
  refuseUnverifiedReset,
  requireFrontDoorForRecovery,
  UNVERIFIED_RESET_MESSAGE,
}
