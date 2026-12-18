/** The id a caller chooses for one create, so a retry finds the row the first attempt made. */
const MIN_REQUEST_ID_LENGTH = 8

const MAX_REQUEST_ID_LENGTH = 64

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]+$/u

const isRequestId = (value: string): boolean =>
  value.length >= MIN_REQUEST_ID_LENGTH &&
  value.length <= MAX_REQUEST_ID_LENGTH &&
  REQUEST_ID_PATTERN.test(value)

export { isRequestId, MAX_REQUEST_ID_LENGTH, MIN_REQUEST_ID_LENGTH, REQUEST_ID_PATTERN }
