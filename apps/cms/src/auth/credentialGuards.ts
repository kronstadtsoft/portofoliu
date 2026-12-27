import { getCloudflareContext } from '@opennextjs/cloudflare'
import { addressLimitKey, withinRateLimit, workerLog } from '@portfolio/shared'
import {
  APIError,
  AuthenticationError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeOperationHook,
  type CollectionBeforeValidateHook,
  type PayloadRequest,
} from 'payload'
import { isOwner } from '../access/owner'
import { frontDoorSecret } from '../env'
import type { User } from '../payload-types'
import { carriesFrontDoorSecret } from './frontDoor'
import { spendOneHash } from './passwordCheck'
import { CHANGING_PASSWORD, RESETTING_PASSWORD, TWO_STEP_CODE } from './passwordContext'
import { PUBLIC_REFUSAL_MESSAGE } from './publicApi'
import { twoStepStatus } from './twoStepStore'

const UNVERIFIED_RESET_MESSAGE =
  'Confirm your email address first, using the link in the message we sent when you signed up. ' +
  'A password can be reset only on a confirmed account.'

const EMAIL_CHANGE_MESSAGE =
  'Only the owner of this deployment can change the email address of an account.'

const PASSWORD_PATCH_MESSAGE =
  'A password is changed through POST /api/users/change-password, which asks for the current ' +
  'one, or reset from the emailed link.'

const OWNER_PASSWORD_PATCH_MESSAGE =
  'Change your password in Settings in the app, which asks for the current one.'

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
// so a stolen session could take the account over for good. The owner's own password is held to
// the same rule: the admin may set anyone's but its own.
const refuseMemberCredentialWrites: CollectionBeforeChangeHook<User> = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update' || req.user === null) {
    return data
  }
  if (isOwner(req.user)) {
    if (originalDoc?.id === req.user.id && changesPasswordOutsideItsFlow(data, req)) {
      throw new APIError(OWNER_PASSWORD_PATCH_MESSAGE, 403)
    }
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

const RECOVERY_OPERATIONS: ReadonlySet<string> = new Set(['forgotPassword', 'resetPassword'])

// Defence in depth behind middleware.ts: a reset over HTTP is served only to apps/web, which
// proves itself with the front-door secret, and Payload's own forgot-password is not served at
// all, since apps/web asks for links through /request-reset. The Local API
// (`payloadAPI === 'local'`) is this worker's own code and is left alone.
const requireFrontDoorForRecovery: CollectionBeforeOperationHook = async (hookArgs) => {
  const { operation, req } = hookArgs
  if (req.payloadAPI !== 'REST' || !RECOVERY_OPERATIONS.has(operation)) {
    return hookArgs.args
  }
  if (operation === 'resetPassword' && (await carriesFrontDoorSecret(req.headers))) {
    return hookArgs.args
  }
  throw new APIError(PUBLIC_REFUSAL_MESSAGE, 403)
}

const PUBLIC_LOGIN_LIMIT_MESSAGE =
  'Too many sign-in attempts for this address in the last minute. Wait a minute, then try again.'

const TOO_MANY_REQUESTS = 429

const log = workerLog('portfolio-cms')

const publicLoginLimiter = (): RateLimit | undefined => {
  try {
    return getCloudflareContext().env.PUBLIC_LOGIN_ADDRESS_LIMITER
  } catch {
    return undefined
  }
}

// The admin's sign-in is otherwise limited only per client address, which a spread of
// addresses walks around. Counted before the lookup and the hash, so it is the same for every
// address and costs a flood nothing to be refused.
const withinPublicLoginLimit = async (email: string): Promise<boolean> => {
  const keySecret = frontDoorSecret()
  return withinRateLimit({
    binding: 'PUBLIC_LOGIN_ADDRESS_LIMITER',
    key: keySecret === '' ? '' : await addressLimitKey(keySecret, 'cms-login', email),
    limiter: keySecret === '' ? undefined : publicLoginLimiter(),
    log,
  })
}

const loginAddress = (data: unknown): string => {
  const email = (data as { email?: unknown } | undefined)?.email
  return typeof email === 'string' ? email.trim().toLowerCase() : ''
}

const loginPassword = (data: unknown): string => {
  const password = (data as { password?: unknown } | undefined)?.password
  return typeof password === 'string' ? password : ''
}

const CODE_AFTER_PASSWORD = /^(.+?)\s?(\d{6})$/su

// The admin's sign-in form has no field for a code, so an owner who uses two-step sign-in types it
// right after the password. Payload checks the password and the session store the code.
const withCodeApart = async <Args extends { data?: unknown }>(
  req: PayloadRequest,
  args: Args,
  { owner, typed }: { readonly owner: number; readonly typed: string },
): Promise<Args> => {
  const [, password, code] = CODE_AFTER_PASSWORD.exec(typed) ?? []
  if (
    password === undefined ||
    code === undefined ||
    !(await twoStepStatus(req.payload, owner)).on
  ) {
    return args
  }
  req.context[TWO_STEP_CODE] = code
  return { ...args, data: { ...(args.data as object), password } }
}

// The public POST /api/users/login serves the owner's admin and nothing else: members sign in
// through apps/web, which carries the front-door secret. Payload answers an unknown address before
// it hashes anything, so every address that is refused here, on either door, costs the same hash
// a real check does: the timing tells nobody which addresses hold a membership.
const refusePublicMemberLogin: CollectionBeforeOperationHook = async (hookArgs) => {
  const { args, operation, req } = hookArgs
  if (operation !== 'login' || req.payloadAPI !== 'REST') {
    return args
  }
  const password = loginPassword(args.data)
  if (password.trim() === '') {
    return args
  }
  const email = loginAddress(args.data)
  const frontDoor = await carriesFrontDoorSecret(req.headers)
  if (!(frontDoor || (await withinPublicLoginLimit(email)))) {
    throw new APIError(PUBLIC_LOGIN_LIMIT_MESSAGE, TOO_MANY_REQUESTS)
  }
  const holder =
    email === ''
      ? null
      : ((await req.payload.db.findOne({
          collection: 'users',
          req,
          where: { email: { equals: email } },
        })) as User | null)
  if (holder !== null && frontDoor) {
    return args
  }
  if (holder !== null && isOwner(holder)) {
    return withCodeApart(req, args, { owner: holder.id, typed: password })
  }
  await spendOneHash(password)
  throw new AuthenticationError(req.t)
}

export {
  EMAIL_CHANGE_MESSAGE,
  OWNER_PASSWORD_PATCH_MESSAGE,
  PASSWORD_PATCH_MESSAGE,
  PUBLIC_LOGIN_LIMIT_MESSAGE,
  refuseMemberCredentialWrites,
  refusePublicMemberLogin,
  refuseUnverifiedReset,
  requireFrontDoorForRecovery,
  UNVERIFIED_RESET_MESSAGE,
}
