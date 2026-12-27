import {
  openJson,
  sealJson,
  sha256Hex,
  TWO_STEP_CHALLENGE_SECONDS,
  TWO_STEP_EXPIRED_CODE,
  TWO_STEP_REQUIRED_CODE,
  TWO_STEP_TOO_MANY_CODE,
  TWO_STEP_WRONG_CODE,
} from '@portfolio/shared'
import { APIError, type Payload } from 'payload'

const CHALLENGE_SEAL = { salt: 'portofoliu-two-step-salt-v1', info: 'challenge-v1' } as const

const UNAUTHORIZED = 401

const TOO_MANY_REQUESTS = 429

// The members' own pages say this in their own words. Only the admin's sign-in form shows it.
const REQUIRED_MESSAGE =
  'This account uses two-step sign-in. Type the six-digit code from your app right after your password.'

const WRONG_MESSAGE =
  'That code is not right, or was already used. Wait for the next one in your app, then try again.'

const TOO_MANY_MESSAGE = 'Too many codes were tried. Wait 15 minutes, then try again.'

const EXPIRED_MESSAGE = 'That took too long. Sign in again.'

// Tied to the stored hash, so a password change ends every first step taken with the old one.
const sealChallenge = async (
  payload: Payload,
  user: { readonly id: number | string; readonly hash?: string | null },
  now: Date = new Date(),
): Promise<string> =>
  sealJson(payload.secret, CHALLENGE_SEAL, {
    uid: user.id,
    pwd: await sha256Hex(user.hash ?? ''),
    exp: now.getTime() + TWO_STEP_CHALLENGE_SECONDS * 1000,
  })

const openChallenge = async (
  payload: Payload,
  sealed: string,
  now: Date = new Date(),
): Promise<{ readonly userId: number; readonly hashDigest: string } | null> => {
  const data = await openJson(payload.secret, CHALLENGE_SEAL, sealed)
  const [userId, hashDigest, expires] = [data?.['uid'], data?.['pwd'], data?.['exp']]
  return typeof userId === 'number' &&
    typeof hashDigest === 'string' &&
    typeof expires === 'number' &&
    expires > now.getTime()
    ? { userId, hashDigest }
    : null
}

const twoStepRequired = (challenge: string | null): APIError =>
  new APIError(REQUIRED_MESSAGE, UNAUTHORIZED, { code: TWO_STEP_REQUIRED_CODE, challenge }, true)

// A member who is signed in and mistypes a code is still signed in, and a 401 would say otherwise.
const wrongCode = (status = UNAUTHORIZED): APIError =>
  new APIError(WRONG_MESSAGE, status, { code: TWO_STEP_WRONG_CODE }, true)

const tooManyCodes = (): APIError =>
  new APIError(TOO_MANY_MESSAGE, TOO_MANY_REQUESTS, { code: TWO_STEP_TOO_MANY_CODE }, true)

const challengeExpired = (): APIError =>
  new APIError(EXPIRED_MESSAGE, UNAUTHORIZED, { code: TWO_STEP_EXPIRED_CODE }, true)

export { challengeExpired, openChallenge, sealChallenge, tooManyCodes, twoStepRequired, wrongCode }
