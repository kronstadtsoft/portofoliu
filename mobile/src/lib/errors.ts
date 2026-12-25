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

/** The same for a sign-in in a browser or with Apple, or null when the member closed it. */
export function signInErrorText(error: unknown, t: Messages, otherwise: string): string | null {
  if (error instanceof ApiError) {
    return errorText(error, t)
  }
  return error instanceof Error && error.message === CANCELLED ? null : otherwise
}
