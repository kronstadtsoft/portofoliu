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
