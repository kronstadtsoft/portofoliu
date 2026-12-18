import {
  ageInHours,
  ageInMinutes,
  connectNext,
  DEFAULT_API_PLAN,
  EMAIL_SHAPE,
  hexOf,
  LINK_EXPIRED_CODE,
  LINK_INVALID_CODE,
  passwordProblem,
  REGISTRATION_FULL_CODE,
  SHORT_PASSWORD_MESSAGE,
  SIGNUP_LINK_HOURS,
} from '@portfolio/shared'
import { addDataAndFileToRequest, type Endpoint, type PayloadRequest, type Where } from 'payload'
import { isUndeliverableAddress, UNDELIVERABLE_ADDRESS_MESSAGE } from '../email/deliverable'
import { sendEmail } from '../email/send'
import { alreadyMemberEmail, resetPasswordEmail, verifyEmail } from '../email/templates'
import { memberCap } from '../env'
import type { User } from '../payload-types'
import { afterResponse } from './afterResponse'
import { carriesFrontDoorSecret } from './frontDoor'
import { BAD_REQUEST, CONFLICT, FORBIDDEN, NOT_ALLOWED, refusal } from './mintKey'
import { CHANGING_PASSWORD, COMPLETING_SIGNUP } from './passwordContext'

const TOKEN_BYTES = 20

const PASSWORD_BYTES = 32

const RESEND_COOLDOWN_MINUTES = 10

const GONE = 410

const RESET_COOLDOWN_MINUTES = 10

const RESET_LINK_MINUTES = 60

const RESET_REUSE_MIN_MINUTES = 15

const ACCEPTED = { message: 'Success' }

const REGISTRATION_FULL_MESSAGE =
  'Registration is full for now. Portofoliu admits a limited number of members while it grows.'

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

const minutesUntil = (at: string | null | undefined): number =>
  Math.floor((Date.parse(at ?? '') - Date.now()) / 60_000)

// Payload's own field, which its forgot-password stamps only when it sends the mail itself; this
// worker sends the mail, so it stamps the field, and every reset mail counts towards it.
const recentlyAskedReset = (user: User): boolean => {
  const sentAt = Date.parse(user.resetPasswordRequestedAt ?? '')
  return !Number.isNaN(sentAt) && Date.now() - sentAt < RESET_COOLDOWN_MINUTES * 60_000
}

// A link is sent again only inside the hour it was first issued for, and only while enough of
// that hour is left to use it; otherwise a fresh one is issued. Nothing ever extends a link.
const reusableResetLink = (user: User): string | null =>
  typeof user.resetPasswordToken === 'string' &&
  user.resetPasswordToken !== '' &&
  minutesUntil(user.resetPasswordExpiration) >= RESET_REUSE_MIN_MINUTES
    ? user.resetPasswordToken
    : null

const linkAge = (
  user: User,
  age: (at: string, now: Date) => number | undefined,
): number | undefined =>
  typeof user.verificationRequestedAt === 'string'
    ? age(user.verificationRequestedAt, new Date())
    : undefined

const withinCooldown = (user: User): boolean => {
  const minutes = linkAge(user, ageInMinutes)
  return minutes !== undefined && minutes < RESEND_COOLDOWN_MINUTES
}

const stampMail = async (req: PayloadRequest, user: User, data: Partial<User>): Promise<void> => {
  const now = new Date().toISOString()
  await req.payload.db.updateOne({
    collection: 'users',
    id: user.id,
    data: { ...data, verificationRequestedAt: now, updatedAt: now },
    req,
    returning: false,
  })
}

// One sign-up mail per address every ten minutes, whichever kind it is, so signup, resend and
// a repeated signup cannot become a way to send one address a stream of mail. The form answers
// the same either way, so the cooldown discloses nothing.
const sendVerification = async (
  req: PayloadRequest,
  user: User,
  next: string | null,
): Promise<void> => {
  if (user._verified === true || withinCooldown(user)) {
    return
  }
  const token = randomHex(TOKEN_BYTES)
  await stampMail(req, user, { _verificationToken: token })
  await sendEmail(req, user.email, verifyEmail({ token, next }))
}

const sendAlreadyMember = async (req: PayloadRequest, user: User): Promise<void> => {
  if (withinCooldown(user)) {
    return
  }
  await stampMail(req, user, {})
  await sendEmail(req, user.email, alreadyMemberEmail({ user }))
}

const createPending = async (req: PayloadRequest, email: string): Promise<User | null> => {
  await req.payload.create({
    collection: 'users',
    data: {
      email,
      password: randomHex(PASSWORD_BYTES),
      plan: DEFAULT_API_PLAN,
      role: 'member',
      status: 'active',
    },
    disableVerificationEmail: true,
    overrideAccess: true,
    req,
  })
  return findByEmail(req, email)
}

// Everything that depends on whether the address is known happens after the response, so the
// answer, and how long it takes, is the same for every address.
const welcome = async (req: PayloadRequest, email: string, next: string | null): Promise<void> => {
  const existing = await findByEmail(req, email)
  if (existing?._verified === true) {
    await sendAlreadyMember(req, existing)
    return
  }
  const pending = existing ?? (await createPending(req, email))
  if (pending !== null) {
    await sendVerification(req, pending, next)
  }
}

const resetLinkWhere = (user: User, reusable: string | null): Where => ({
  and: [
    { id: { equals: user.id } },
    { email: { equals: user.email } },
    ...(reusable === null ? [] : [{ resetPasswordToken: { equals: reusable } }]),
  ],
})

// A link that still works is sent again rather than replaced, so asking twice never kills the
// first message's link, and the mail says how many of its minutes are left. The link and the
// stamp are one write, made only while the account still has the address it was found by and,
// for a link sent again, still holds that link: no mail goes to an address replaced meanwhile.
const sendResetLink = async (req: PayloadRequest, user: User): Promise<void> => {
  if (user._verified !== true) {
    await sendVerification(req, user, null)
    return
  }
  if (recentlyAskedReset(user)) {
    return
  }
  const reusable = reusableResetLink(user)
  const token = reusable ?? randomHex(TOKEN_BYTES)
  const now = Date.now()
  const issued =
    reusable === null
      ? {
          resetPasswordToken: token,
          resetPasswordExpiration: new Date(now + RESET_LINK_MINUTES * 60_000).toISOString(),
        }
      : {}
  const stamped = await req.payload.db.updateOne({
    collection: 'users',
    data: { ...issued, resetPasswordRequestedAt: new Date(now).toISOString() },
    options: { atomic: true },
    req,
    where: resetLinkWhere(user, reusable),
  })
  if (stamped === null) {
    return
  }
  const minutesLeft =
    reusable === null ? RESET_LINK_MINUTES : minutesUntil(user.resetPasswordExpiration)
  await sendEmail(req, user.email, resetPasswordEmail({ minutesLeft, token, user }))
}

const inBackground = (req: PayloadRequest, label: string, work: () => Promise<void>): void => {
  afterResponse(
    work().catch((error: unknown) => {
      req.payload.logger.error({ msg: `${label} failed`, err: error })
    }),
  )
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
    if (isUndeliverableAddress(email)) {
      return refusal(UNDELIVERABLE_ADDRESS_MESSAGE, BAD_REQUEST)
    }
    if (await registrationFull(req)) {
      return refusal(REGISTRATION_FULL_MESSAGE, CONFLICT, REGISTRATION_FULL_CODE)
    }
    const next = connectNext(stringField(req, 'next'))
    inBackground(req, 'registration', () => welcome(req, email, next))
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

    const pending = await pendingSignup(req, token)
    if (pending instanceof Response) {
      return pending
    }
    if (typeof password !== 'string') {
      return refusal(SHORT_PASSWORD_MESSAGE, BAD_REQUEST)
    }
    const problem = passwordProblem(password, { email: pending.email, name })
    if (problem !== null) {
      return refusal(problem, BAD_REQUEST)
    }

    const member = await req.payload.update({
      collection: 'users',
      context: { [CHANGING_PASSWORD]: true, [COMPLETING_SIGNUP]: true },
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
    return Response.json({ email: member.email })
  }),
}

const recoveryEndpoint = (
  path: string,
  label: string,
  send: (req: PayloadRequest, user: User) => Promise<void>,
): Endpoint => ({
  path,
  method: 'post',
  handler: frontDoorOnly((req) => {
    const email = stringField(req, 'email').toLowerCase()
    if (email === '') {
      return Promise.resolve(refusal('Missing email.', BAD_REQUEST))
    }
    inBackground(req, label, async () => {
      const user = await findByEmail(req, email)
      if (user !== null) {
        await send(req, user)
      }
    })
    return Promise.resolve(Response.json(ACCEPTED))
  }),
})

const resendVerification = recoveryEndpoint(
  '/resend-verification',
  'resend-verification',
  (req, user) => sendVerification(req, user, null),
)

// Payload's forgot-password sends its own HTML-only mail and knows nothing of an address that
// never set its password; this one sends a pending signup its set-password link instead.
const requestReset = recoveryEndpoint('/request-reset', 'request-reset', sendResetLink)

export { completeSignup, linkAddress, register, requestReset, resendVerification }
