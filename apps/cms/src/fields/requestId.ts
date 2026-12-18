import { isRequestId, MAX_REQUEST_ID_LENGTH } from '@portfolio/shared'
import type { TextField } from 'payload'

const REFUSED =
  'A request id is 8 to 64 letters, digits, dots, colons, underscores or hyphens, such as a UUID.'

// Set once by the caller that created the row, so a retried create finds the row its first
// attempt made. Unique per owner through REQUEST_ID_INDEX; SQLite lets any number of rows hold none.
const requestIdField: TextField = {
  name: 'requestId',
  type: 'text',
  maxLength: MAX_REQUEST_ID_LENGTH,
  access: { update: () => false },
  admin: { hidden: true },
  validate: (value: string | null | undefined) =>
    value === null || value === undefined || isRequestId(value) ? true : REFUSED,
}

const REQUEST_ID_INDEX = { fields: ['owner', 'requestId'], unique: true }

export { REQUEST_ID_INDEX, requestIdField }
