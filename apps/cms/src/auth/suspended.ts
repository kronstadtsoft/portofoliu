import { ACCOUNT_SUSPENDED_CODE, type AccountSuspendedData } from '@portfolio/shared'
import { APIError } from 'payload'

const SUSPENDED_LOGIN_MESSAGE = 'This account is suspended.'

// The one answer a suspended account gets, whichever act it tried; apps/web reads the code and
// shows its suspended screen.
const accountSuspended = (): APIError<AccountSuspendedData> => {
  const details: AccountSuspendedData = { code: ACCOUNT_SUSPENDED_CODE }
  return new APIError(SUSPENDED_LOGIN_MESSAGE, 403, details, true)
}

export { accountSuspended }
