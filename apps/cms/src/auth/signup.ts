import {
  ageInHours,
  ageInMinutes,
  DEFAULT_API_PLAN,
  EMAIL_SHAPE,
  hexOf,
  LINK_EXPIRED_CODE,
  LINK_INVALID_CODE,
  MIN_PASSWORD_LENGTH,
  REGISTRATION_FULL_CODE,
  SHORT_PASSWORD_MESSAGE,
  SIGNUP_LINK_HOURS,
} from '@portfolio/shared'
import {
  APIError,
  addDataAndFileToRequest,
  type Endpoint,
  type PayloadRequest,
  type Where,
} from 'payload'
import { verifyEmailHtml, verifyEmailSubject } from '../email/templates'
import { memberCap } from '../env'
import { notifyOwnersOfNewAccount } from '../hooks/newAccountNotice'
import type { User } from '../payload-types'
import { carriesFrontDoorSecret } from './frontDoor'
import { BAD_REQUEST, CONFLICT, FORBIDDEN, NOT_ALLOWED, refusal } from './mintKey'
import { CHANGING_PASSWORD } from './passwordContext'

const TOKEN_BYTES = 20

const PASSWORD_BYTES = 32

const RESEND_COOLDOWN_MINUTES = 10

const GONE = 410

const BAD_GATEWAY = 502

const ACCEPTED = { message: 'Success' }

const REGISTRATION_FULL_MESSAGE =
  'Registration is full for now. Portofoliu admits a limited number of accounts while it grows.'

const randomHex = (bytes: number): string =>
  hexOf(crypto.getRandomValues(new Uint8Array(bytes)).buffer)

const stringField = (req: PayloadRequest, name: string): string => {
  const value = (req.data as Record<string, unknown> | undefined)?.[name]
  return typeof value === 'string' ? value.trim() : ''
}

const findUser = async (req: PayloadRequest, where: Where): Promise<User | null> =>
  (await req.payload.db.findOne({ collection: 'users', req, where })) as User | null

const findByEmail = (req: PayloadRequest, email: string): Promise<User | null> =>
  findUser(req, { email: { equals: email } })

const linkAge = (
  user: User,
  age: (at: string, now: Date) => number | undefined,
): number | undefined =>
  typeof user.verificationRequestedAt === 'string'
    ? age(user.verificationRequestedAt, new Date())
    : undefined

// The cooldown keeps signup, resend and a repeated signup from becoming a way to send one
// address a stream of mail; the form answers the same either way, so it discloses nothing.
const sendVerification = async (req: PayloadRequest, user: User): Promise<void> => {
  const minutes = linkAge(user, ageInMinutes)
  if (user._verified === true || (minutes !== undefined && minutes < RESEND_COOLDOWN_MINUTES)) {
    return
  }
  const token = randomHex(TOKEN_BYTES)
  const now = new Date().toISOString()
  await req.payload.db.updateOne({
    collection: 'users',
    id: user.id,
    data: { ...user, _verificationToken: token, verificationRequestedAt: now, updatedAt: now },
    req,
    returning: false,
  })
  await req.payload.sendEmail({
    to: user.email,
    subject: verifyEmailSubject(),
    html: verifyEmailHtml({ token, user }),
  })
}

// Confirmed members only: an address that never used its link holds no ledger, and counting
// it would let a stream of junk signups close registration.
const registrationFull = async (req: PayloadRequest): Promise<boolean> => {
  const { totalDocs } = await req.payload.count({
    collection: 'users',
    overrideAccess: true,
    req,
    where: {
      and: [
        { role: { equals: 'member' } },
        { status: { equals: 'active' } },
        { _verified: { equals: true } },
      ],
    },
  })
  return totalDocs >= memberCap()
}

const frontDoorOnly =
  (handler: (req: PayloadRequest) => Promise<Response>) =>
  async (req: PayloadRequest): Promise<Response> => {
    if (!(await carriesFrontDoorSecret(req.headers))) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }
    await addDataAndFileToRequest(req)
    return handler(req)
  }

const register: Endpoint = {
  path: '/register',
  method: 'post',
  handler: frontDoorOnly(async (req) => {
    const email = stringField(req, 'email').toLowerCase()
    if (!EMAIL_SHAPE.test(email)) {
      return refusal('That does not look like an email address.', BAD_REQUEST)
    }

    // Before the lookup: answering "full" only for unknown addresses would tell anyone which
    // addresses already hold an account.
    if (await registrationFull(req)) {
      return refusal(REGISTRATION_FULL_MESSAGE, CONFLICT, REGISTRATION_FULL_CODE)
    }

    const existing = await findByEmail(req, email)
    if (existing !== null) {
      await sendVerification(req, existing)
      return Response.json(ACCEPTED)
    }

    try {
      await req.payload.create({
        collection: 'users',
        data: {
          email,
          password: randomHex(PASSWORD_BYTES),
          plan: DEFAULT_API_PLAN,
          role: 'member',
          status: 'active',
          verificationRequestedAt: new Date().toISOString(),
        },
        overrideAccess: true,
        req,
      })
    } catch (error) {
      if (error instanceof APIError && error.status === BAD_REQUEST) {
        return refusal(error.message, BAD_REQUEST)
      }
      req.payload.logger.error({ msg: 'registration failed', err: error })
      return refusal('The account could not be created. Try again in a moment.', BAD_GATEWAY)
    }

    return Response.json(ACCEPTED)
  }),
}

const findByToken = (req: PayloadRequest, token: string, where: Where): Promise<User | null> =>
  token === '' ? Promise.resolve(null) : findUser(req, where)

const pendingSignup = async (req: PayloadRequest, token: string): Promise<User | Response> => {
  const pending = await findByToken(req, token, { _verificationToken: { equals: token } })
  if (pending === null || pending._verified === true) {
    return refusal(
      'That link has already been used or was never valid.',
      BAD_REQUEST,
      LINK_INVALID_CODE,
    )
  }
  const hours = linkAge(pending, ageInHours)
  if (hours === undefined || hours >= SIGNUP_LINK_HOURS) {
    return refusal(`That link is older than ${SIGNUP_LINK_HOURS} hours.`, GONE, LINK_EXPIRED_CODE)
  }
  return pending
}

// The same test Payload's resetPasswordOperation applies before it spends a reset token.
const pendingReset = async (req: PayloadRequest, token: string): Promise<User | Response> => {
  const pending = await findByToken(req, token, {
    resetPasswordToken: { equals: token },
    resetPasswordExpiration: { greater_than: new Date().toISOString() },
  })
  if (pending === null) {
    return refusal(
      'That link has already been used or has expired.',
      BAD_REQUEST,
      LINK_INVALID_CODE,
    )
  }
  return pending
}

const pendingFor = (
  purpose: string,
): ((req: PayloadRequest, token: string) => Promise<User | Response>) | null => {
  if (purpose === 'signup') {
    return pendingSignup
  }
  return purpose === 'reset' ? pendingReset : null
}

// Discloses the address only to the token holder, who already holds the mail it came in.
const linkAddress: Endpoint = {
  path: '/link-address',
  method: 'post',
  handler: frontDoorOnly(async (req) => {
    const token = stringField(req, 'token')
    const lookup = pendingFor(stringField(req, 'purpose'))
    if (lookup === null) {
      return refusal('Unknown link purpose.', BAD_REQUEST)
    }
    const pending = await lookup(req, token)
    return pending instanceof Response ? pending : Response.json({ email: pending.email })
  }),
}

const completeSignup: Endpoint = {
  path: '/complete-signup',
  method: 'post',
  handler: frontDoorOnly(async (req) => {
    const token = stringField(req, 'token')
    const password = (req.data as Record<string, unknown> | undefined)?.['password']
    const name = stringField(req, 'name')

    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      return refusal(SHORT_PASSWORD_MESSAGE, BAD_REQUEST)
    }

    const pending = await pendingSignup(req, token)
    if (pending instanceof Response) {
      return pending
    }

    const member = await req.payload.update({
      collection: 'users',
      context: { [CHANGING_PASSWORD]: true },
      id: pending.id,
      data: {
        password,
        _verified: true,
        _verificationToken: null,
        ...(name === '' ? {} : { name }),
      },
      overrideAccess: true,
      req,
    })
    if (member.status === 'active') {
      await notifyOwnersOfNewAccount(req, member)
    }

    return Response.json({ email: member.email })
  }),
}

const resendVerification: Endpoint = {
  path: '/resend-verification',
  method: 'post',
  handler: frontDoorOnly(async (req) => {
    const email = stringField(req, 'email').toLowerCase()
    if (email === '') {
      return refusal('Missing email.', BAD_REQUEST)
    }
    try {
      const user = await findByEmail(req, email)
      if (user !== null) {
        await sendVerification(req, user)
      }
    } catch (error) {
      req.payload.logger.error({ msg: 'resend-verification failed', err: error })
    }
    return Response.json(ACCEPTED)
  }),
}

export { completeSignup, linkAddress, register, resendVerification }
