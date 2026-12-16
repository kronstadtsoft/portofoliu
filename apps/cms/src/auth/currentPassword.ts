import type { PayloadRequest } from 'payload'
import { passwordMatches } from './passwordCheck'

const INVALID_CURRENT_PASSWORD_CODE = 'INVALID_CURRENT_PASSWORD'

const INVALID_CURRENT_PASSWORD_MESSAGE = 'Current password is incorrect.'

const BAD_REQUEST = 400

const currentPasswordOf = (data: unknown): string => {
  const value = (data as { currentPassword?: unknown } | undefined)?.currentPassword
  return typeof value === 'string' ? value : ''
}

// Asked before the acts a borrowed browser must not be enough for: a new password, a new key,
// and deleting the membership.
const holdsPassword = async (
  req: PayloadRequest,
  holder: number,
  password: string,
): Promise<boolean> =>
  passwordMatches(
    (await req.payload.db.findOne({
      collection: 'users',
      req,
      where: { id: { equals: holder } },
    })) as { hash?: unknown; salt?: unknown } | null,
    password,
  )

const wrongCurrentPassword = (): Response =>
  Response.json(
    {
      errors: [{ message: INVALID_CURRENT_PASSWORD_MESSAGE }],
      code: INVALID_CURRENT_PASSWORD_CODE,
    },
    { headers: { 'Cache-Control': 'private, no-store' }, status: BAD_REQUEST },
  )

export {
  currentPasswordOf,
  holdsPassword,
  INVALID_CURRENT_PASSWORD_CODE,
  INVALID_CURRENT_PASSWORD_MESSAGE,
  wrongCurrentPassword,
}
