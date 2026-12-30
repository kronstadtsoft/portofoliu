import { EMAIL_UNCONFIRMED_CODE } from '@portfolio/shared'
import { type CollectionAfterErrorHook, UnverifiedEmail } from 'payload'

// Payload's own refusal carries no code, so apps/web could not tell it from a fault.
const nameUnconfirmedLogin: CollectionAfterErrorHook = ({ error }) =>
  error instanceof UnverifiedEmail
    ? {
        response: {
          errors: [
            { name: error.name, message: error.message, data: { code: EMAIL_UNCONFIRMED_CODE } },
          ],
        },
      }
    : undefined

export { nameUnconfirmedLogin }
