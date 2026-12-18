import { getCloudflareContext } from '@opennextjs/cloudflare'
import { withinRateLimit, workerLog } from '@portfolio/shared'
import type { PayloadRequest } from 'payload'
import { passwordMatches } from './passwordCheck'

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
    { errors: [{ message: TOO_MANY_PASSWORD_CHECKS_MESSAGE }] },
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

// Null means the holder proved the password.
const currentPasswordRefusal = async (
  req: PayloadRequest,
  holder: Holder,
  password: string,
): Promise<Response | null> => {
  const proven = await provenHash(req, holder, password)
  return proven instanceof Response ? proven : null
}

export {
  currentPasswordOf,
  currentPasswordRefusal,
  INVALID_CURRENT_PASSWORD_CODE,
  INVALID_CURRENT_PASSWORD_MESSAGE,
  provenHash,
  TOO_MANY_PASSWORD_CHECKS_MESSAGE,
}
