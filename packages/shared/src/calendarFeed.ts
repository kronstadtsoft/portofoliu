import { base64url } from './secrets'

const FEED_TOKEN_BYTES = 32

const FEED_TOKEN = /^[A-Za-z0-9_-]{43}$/

/** The secret part of a calendar link. Whoever holds it can read the calendar, and nothing else. */
const mintFeedToken = (): string =>
  base64url(crypto.getRandomValues(new Uint8Array(FEED_TOKEN_BYTES)))

const isFeedToken = (value: unknown): value is string =>
  typeof value === 'string' && FEED_TOKEN.test(value)

export { isFeedToken, mintFeedToken }
