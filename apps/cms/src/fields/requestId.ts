import type { TextField } from 'payload'

const MAX_REQUEST_ID_LENGTH = 64

// Set once by the caller that created the row, so a retried create finds the row its first
// attempt made. Unique per owner through REQUEST_ID_INDEX; SQLite lets any number of rows hold none.
const requestIdField: TextField = {
  name: 'requestId',
  type: 'text',
  maxLength: MAX_REQUEST_ID_LENGTH,
  access: { update: () => false },
  admin: { hidden: true },
}

const REQUEST_ID_INDEX = { fields: ['owner', 'requestId'], unique: true }

export { MAX_REQUEST_ID_LENGTH, REQUEST_ID_INDEX, requestIdField }
