import { getCloudflareContext } from '@opennextjs/cloudflare'
import { REAUTH_REQUIRED_CODE, withinRateLimit, workerLog } from '@portfolio/shared'
import type { PayloadRequest } from 'payload'
import type { User } from '../payload-types'
import { passwordMatches } from './passwordCheck'
import { hasFreshSocialSession } from './socialIdentities'

const INVALID_CURRENT_PASSWORD_CODE = 'INVALID_CURRENT_PASSWORD'

const INVALID_CURRENT_PASSWORD_MESSAGE = 'Current password is incorrect.'

const TOO_MANY_PASSWORD_CHECKS_MESSAGE =
  'Too many password attempts in the last minute. Wait a minute, then try again.'

const BAD_REQUEST = 400

const TOO_MANY_REQUESTS = 429

const RETRY_AFTER_SECONDS = 60

const NO_STORE = { 'Cache-Control': 'private, no-store' }

const log = workerLog('portfolio-cms')

const currentPasswordOf = (data: unknown): string => {
  const value = (data as { currentPassword?: unknown } | undefined)?.currentPassword
  return typeof value === 'string' ? value : ''
}

const passwordCheckLimiter = (): RateLimit | undefined => {
  try {
    return getCloudflareContext().env.PASSWORD_CHECK_LIMITER
  } catch {
    return undefined
  }
}

interface Holder {
  readonly id: number
  readonly createdAt: string
}

// D1 hands a deleted member's id to the next row created, so the id alone would carry one
// member's spent attempts over to a stranger; the creation time tells the two apart.
const withinPasswordChecks = (holder: Holder): Promise<boolean> =>
  withinRateLimit({
    binding: 'PASSWORD_CHECK_LIMITER',
    key: `password:${String(holder.id)}:${holder.createdAt}`,
    limiter: passwordCheckLimiter(),
    log,
  })

const tooManyPasswordChecks = (): Response =>
  Response.json(
    { errors: [{ message: TOO_MANY_PASSWORD_CHECKS_MESSAGE }], code: 'too-many-attempts' },
    {
      headers: { ...NO_STORE, 'Retry-After': String(RETRY_AFTER_SECONDS) },
      status: TOO_MANY_REQUESTS,
    },
  )

const wrongCurrentPassword = (): Response =>
  Response.json(
    {
      errors: [{ message: INVALID_CURRENT_PASSWORD_MESSAGE }],
      code: INVALID_CURRENT_PASSWORD_CODE,
    },
    { headers: NO_STORE, status: BAD_REQUEST },
  )

// Asked before the acts a borrowed browser must not be enough for: a new password, a new key,
// and deleting the membership. The limiter is counted before the hash, so a guesser past it
// costs no PBKDF2 work. Answers the stored hash the password was proven against, or the refusal.
const provenHash = async (
  req: PayloadRequest,
  holder: Holder,
  password: string,
): Promise<string | Response> => {
  if (!(await withinPasswordChecks(holder))) {
    return tooManyPasswordChecks()
  }
  const row = (await req.payload.db.findOne({
    collection: 'users',
    req,
    where: { id: { equals: holder.id } },
  })) as { hash?: unknown; salt?: unknown } | null
  return typeof row?.hash === 'string' && (await passwordMatches(row, password))
    ? row.hash
    : wrongCurrentPassword()
}

const signInAgain = (before: string): Response =>
  Response.json(
    {
      errors: [{ message: `Sign in again with Apple or Google before ${before}.` }],
      code: REAUTH_REQUIRED_CODE,
    },
    { headers: NO_STORE, status: BAD_REQUEST },
  )

// A member who joined with Apple or Google has no password to type, so a fresh sign-in stands in
// for one. Neither provider lets a site insist on their password again, so this is weaker than our
// own: a member who wants more sets a password, and every new key is announced by email. Answers
// the refusal, or null once the member has proven it is them.
const unprovenRefusal = async (
  req: PayloadRequest,
  holder: User,
  { password, before }: { readonly password: string; readonly before: string },
): Promise<Response | null> => {
  if (holder.hasPassword === false) {
    return hasFreshSocialSession(holder) ? null : signInAgain(before)
  }
  const proven = await provenHash(req, holder, password)
  return proven instanceof Response ? proven : null
}

export {
  currentPasswordOf,
  INVALID_CURRENT_PASSWORD_CODE,
  INVALID_CURRENT_PASSWORD_MESSAGE,
  provenHash,
  signInAgain,
  TOO_MANY_PASSWORD_CHECKS_MESSAGE,
  unprovenRefusal,
}
