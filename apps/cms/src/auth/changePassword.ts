import { MIN_PASSWORD_LENGTH, SHORT_PASSWORD_MESSAGE } from '@portfolio/shared'
import {
  AuthenticationError,
  addDataAndFileToRequest,
  type Endpoint,
  LockedAuth,
  type PayloadRequest,
} from 'payload'
import { authedByKey } from '../access/apiKey'
import { BAD_REQUEST, FORBIDDEN, NOT_ALLOWED, NOT_SIGNED_IN, UNAUTHORIZED } from './mintKey'
import { CHANGING_PASSWORD } from './passwordContext'

const INVALID_CURRENT_PASSWORD_CODE = 'INVALID_CURRENT_PASSWORD'

const INVALID_CURRENT_PASSWORD_MESSAGE = 'Current password is incorrect.'

const LOCKED_MESSAGE =
  'Too many wrong passwords. This account is locked for a few minutes; try again later.'

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const

const answer = (body: unknown, status: number): Response =>
  Response.json(body, { headers: NO_STORE, status })

const refusal = (message: string, status: number, code?: string): Response =>
  answer({ errors: [{ message }], ...(code === undefined ? {} : { code }) }, status)

interface PasswordChange {
  readonly currentPassword: string
  readonly newPassword: string
}

const passwordsFrom = (data: unknown): PasswordChange | null => {
  const body = (data ?? {}) as { currentPassword?: unknown; newPassword?: unknown }
  return typeof body.currentPassword === 'string' && typeof body.newPassword === 'string'
    ? { currentPassword: body.currentPassword, newPassword: body.newPassword }
    : null
}

// Payload's own login checks the password: the same hash parameters, the same failed-attempt
// count and lockout as the sign-in form, so this endpoint is no faster a guessing oracle. The
// session it opens is evicted with every other one when the password changes below. Use
// `instanceof` rather than `.name`, because production builds minify error class names.
const currentPasswordVerdict = async (
  req: PayloadRequest,
  email: string,
  password: string,
): Promise<Response | null> => {
  try {
    await req.payload.login({ collection: 'users', data: { email, password }, depth: 0 })
    return null
  } catch (error) {
    if (error instanceof LockedAuth) {
      return refusal(LOCKED_MESSAGE, FORBIDDEN)
    }
    if (error instanceof AuthenticationError) {
      return refusal(INVALID_CURRENT_PASSWORD_MESSAGE, BAD_REQUEST, INVALID_CURRENT_PASSWORD_CODE)
    }
    throw error
  }
}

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

const changePassword: Endpoint = {
  path: '/change-password',
  method: 'post',
  handler: async (req) => {
    const refused = signedInRefusal(req)
    if (refused !== null || req.user === null) {
      return refused ?? refusal(NOT_SIGNED_IN, UNAUTHORIZED)
    }
    await addDataAndFileToRequest(req)
    const asked = passwordsFrom(req.data)
    if (asked === null || asked.newPassword.length < MIN_PASSWORD_LENGTH) {
      return refusal(SHORT_PASSWORD_MESSAGE, BAD_REQUEST)
    }
    const wrong = await currentPasswordVerdict(req, req.user.email, asked.currentPassword)
    if (wrong !== null) {
      return wrong
    }
    await req.payload.update({
      collection: 'users',
      context: { [CHANGING_PASSWORD]: true },
      data: { password: asked.newPassword },
      id: req.user.id,
      overrideAccess: true,
      req,
    })
    return answer({ ok: true }, 200)
  },
}

export {
  changePassword,
  INVALID_CURRENT_PASSWORD_CODE,
  INVALID_CURRENT_PASSWORD_MESSAGE,
  LOCKED_MESSAGE,
}
