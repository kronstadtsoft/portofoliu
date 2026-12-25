import { fill } from '@/i18n'
import type { Messages } from '@/i18n/messages'
import { ApiError } from './api'

/** What went wrong, in the member's language where the failure has a code this app knows. */
export function errorText(error: unknown, t: Messages): string {
  if (!(error instanceof ApiError)) {
    return t.common.offlineError
  }
  const known: Readonly<Record<string, string>> = t.common.failures
  const text = error.code === null ? undefined : known[error.code]
  if (text === undefined || (text.includes('{about}') && error.about === null)) {
    return error.message
  }
  return fill(text, { about: error.about ?? '' })
}

/** What a sign-in outside this app ends with when the member closed it. Nothing went wrong then. */
export const CANCELLED = 'browserCancelled'

/** Why a sign-in page came back to the app without a code, from the name it put in the address. */
function callbackError(name: string | null): Error {
  switch (name) {
    case 'access_denied':
      return new Error(CANCELLED)
    case 'account_suspended':
      return new ApiError('This membership is suspended.', 403, 'account-suspended')
    case 'registration_full':
      return new ApiError('Registration is full for now.', 409, 'registration-full')
    case 'rate_limited':
      return new ApiError('Too many attempts.', 429, 'too-many-attempts')
    default:
      return new Error(name ?? 'no sign-in code came back')
  }
}

/** The code a sign-in page sent back to the app. Throws when it sent none, or for another try. */
export function signInCodeOf(callback: string, state: string): string {
  const { searchParams } = new URL(callback)
  if (searchParams.get('state') !== state) {
    throw new Error('the answer belongs to another sign-in')
  }
  const error = searchParams.get('error')
  const code = searchParams.get('code')
  if (error !== null || !code) {
    throw callbackError(error)
  }
  return code
}

/** The same for a sign-in in a browser or with Apple, or null when the member closed it. */
export function signInErrorText(error: unknown, t: Messages, otherwise: string): string | null {
  if (error instanceof ApiError) {
    return errorText(error, t)
  }
  return error instanceof Error && error.message === CANCELLED ? null : otherwise
}
