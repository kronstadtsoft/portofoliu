import {
  ACCOUNT_SUSPENDED_CODE,
  DEFAULT_API_PLAN,
  EMAIL_SHAPE,
  hexOf,
  isSocialProvider,
  OTHER_MEMBER_CODE,
  REGISTRATION_FULL_CODE,
  SESSION_SECONDS,
  type SocialProvider,
  sha256Hex,
} from '@portfolio/shared'
import {
  addDataAndFileToRequest,
  type Endpoint,
  getFieldsToSign,
  jwtSign,
  type PayloadRequest,
} from 'payload'
import { isUndeliverableAddress, UNDELIVERABLE_ADDRESS_MESSAGE } from '../email/deliverable'
import { memberCap } from '../env'
import type { User } from '../payload-types'
import { answer } from './changePassword'
import { carriesFrontDoorSecret } from './frontDoor'
import { BAD_REQUEST, CONFLICT, FORBIDDEN, NOT_ALLOWED, refusal } from './mintKey'
import { CHANGING_PASSWORD, COMPLETING_SIGNUP, TWO_STEP_CODE } from './passwordContext'
import { usersSessionStore } from './sessionStore'
import { findUserIdByIdentity, readUserIdentities, upsertIdentity } from './socialIdentities'
import { accountSuspended } from './suspended'
import { challengeExpired, openChallenge } from './twoStepChallenge'

const PASSWORD_BYTES = 32
const MAX_SUBJECT_LENGTH = 255
const MAX_NAME_LENGTH = 120
const MAX_REVOCATION_TOKEN_LENGTH = 4096

const REGISTRATION_FULL_MESSAGE =
  'Registration is full for now. Portofoliu admits a limited number of members while it grows.'

const SUSPENDED_MESSAGE =
  'This membership is suspended and cannot sign in. Write to support if you believe this is a mistake.'

const OTHER_MEMBER = 'That sign-in is not linked to this membership.'

const randomHex = (bytes: number): string =>
  hexOf(crypto.getRandomValues(new Uint8Array(bytes)).buffer)

const textField = (data: Record<string, unknown> | undefined, key: string): string => {
  const value = data?.[key]
  return typeof value === 'string' ? value.trim() : ''
}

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

interface ParsedOAuthInput {
  readonly provider: SocialProvider
  readonly subject: string
  readonly email: string
  readonly emailVerified: boolean
  readonly name: string | null
  readonly revocationToken: string | null
  /** Set when a signed-in member is signing in again: nobody else may come out of it. */
  readonly member: number | null
}

const parseOAuthInput = (data: Record<string, unknown> | undefined): ParsedOAuthInput | string => {
  const provider = data?.['provider']
  if (!isSocialProvider(provider)) {
    return 'Unsupported sign-in provider.'
  }
  const subject = textField(data, 'subject')
  if (subject === '' || subject.length > MAX_SUBJECT_LENGTH) {
    return 'Missing provider subject.'
  }
  const email = textField(data, 'email').toLowerCase()
  const emailVerified = data?.['emailVerified'] === true
  const rawName = textField(data, 'name')
  const name = rawName === '' ? null : rawName.slice(0, MAX_NAME_LENGTH)
  const rawRevocation = textField(data, 'revocationToken')
  if (rawRevocation.length > MAX_REVOCATION_TOKEN_LENGTH) {
    return 'Invalid revocation token.'
  }
  return {
    provider,
    subject,
    email,
    emailVerified,
    name,
    revocationToken: rawRevocation === '' ? null : rawRevocation,
    member: typeof data?.['member'] === 'number' ? data['member'] : null,
  }
}

const findUserById = async (req: PayloadRequest, id: number): Promise<User | null> =>
  (await req.payload.db.findOne({
    collection: 'users',
    req,
    where: { id: { equals: id } },
  })) as User | null

const findUserByEmail = async (req: PayloadRequest, email: string): Promise<User | null> =>
  (await req.payload.db.findOne({
    collection: 'users',
    req,
    where: { email: { equals: email } },
  })) as User | null

const resolveOAuthUser = async (
  req: PayloadRequest,
  input: ParsedOAuthInput,
): Promise<User | Response> => {
  const linkedUserId = await findUserIdByIdentity(req.payload, input.provider, input.subject)
  if (input.member !== null && linkedUserId !== input.member) {
    return refusal(OTHER_MEMBER, FORBIDDEN, OTHER_MEMBER_CODE)
  }
  if (linkedUserId !== null) {
    const existing = await findUserById(req, linkedUserId)
    if (existing !== null) {
      if (existing.status === 'suspended') {
        return refusal(SUSPENDED_MESSAGE, FORBIDDEN, ACCOUNT_SUSPENDED_CODE)
      }
      if (existing.role === 'agent') {
        return refusal(NOT_ALLOWED, FORBIDDEN)
      }
      await upsertIdentity(req.payload, {
        userId: existing.id,
        provider: input.provider,
        subject: input.subject,
        email: input.email || null,
        revocationToken: input.revocationToken,
      })
      return existing
    }
  }

  if (input.email === '' || !input.emailVerified) {
    return refusal(
      'Your sign-in provider did not share a verified email address. Try again or sign in with email and password.',
      BAD_REQUEST,
    )
  }
  if (!EMAIL_SHAPE.test(input.email)) {
    return refusal('That does not look like an email address.', BAD_REQUEST)
  }
  if (isUndeliverableAddress(input.email)) {
    return refusal(UNDELIVERABLE_ADDRESS_MESSAGE, BAD_REQUEST)
  }

  const byEmail = await findUserByEmail(req, input.email)
  if (byEmail !== null) {
    if (byEmail.status === 'suspended') {
      return refusal(SUSPENDED_MESSAGE, FORBIDDEN, ACCOUNT_SUSPENDED_CODE)
    }
    if (byEmail.role === 'agent') {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }
    if (byEmail._verified === true) {
      // Auto-link only when both the provider email and the Portofoliu account are verified.
      await upsertIdentity(req.payload, {
        userId: byEmail.id,
        provider: input.provider,
        subject: input.subject,
        email: input.email,
        revocationToken: input.revocationToken,
      })
      return byEmail
    }
    // Pending unverified signup: check member cap, invalidate any prior emailed link, rotate the
    // unchosen random password, mark verified and passwordless, then link this verified identity.
    if (await registrationFull(req)) {
      return refusal(REGISTRATION_FULL_MESSAGE, CONFLICT, REGISTRATION_FULL_CODE)
    }
    await req.payload.update({
      collection: 'users',
      context: { [CHANGING_PASSWORD]: true, [COMPLETING_SIGNUP]: true },
      id: byEmail.id,
      data: {
        password: randomHex(PASSWORD_BYTES),
        _verified: true,
        _verificationToken: null,
        hasPassword: false,
        ...(input.name !== null && !byEmail.name ? { name: input.name } : {}),
      },
      overrideAccess: true,
      req,
    })
    const promoted = await findUserById(req, byEmail.id)
    if (promoted === null) {
      return refusal('Could not complete sign-in. Try again.', BAD_REQUEST)
    }
    await upsertIdentity(req.payload, {
      userId: promoted.id,
      provider: input.provider,
      subject: input.subject,
      email: input.email,
      revocationToken: input.revocationToken,
    })
    return promoted
  }

  if (await registrationFull(req)) {
    return refusal(REGISTRATION_FULL_MESSAGE, CONFLICT, REGISTRATION_FULL_CODE)
  }

  const created = (await req.payload.create({
    collection: 'users',
    data: {
      email: input.email,
      ...(input.name === null ? {} : { name: input.name }),
      password: randomHex(PASSWORD_BYTES),
      plan: DEFAULT_API_PLAN,
      role: 'member',
      status: 'active',
      _verified: true,
      hasPassword: false,
    },
    disableVerificationEmail: true,
    overrideAccess: true,
    req,
  })) as User

  const fresh = (await findUserById(req, created.id)) ?? created
  await upsertIdentity(req.payload, {
    userId: fresh.id,
    provider: input.provider,
    subject: input.subject,
    email: input.email,
    revocationToken: input.revocationToken,
  })
  return fresh
}

const mintSessionForUser = async (
  req: PayloadRequest,
  user: User,
): Promise<{ readonly token: string; readonly exp: number }> => {
  const collectionConfig = req.payload.collections['users']?.config
  if (collectionConfig === undefined) {
    throw new Error('Users collection config unavailable')
  }
  const sid = crypto.randomUUID()
  const now = new Date()
  const tokenExpiration = collectionConfig.auth.tokenExpiration ?? SESSION_SECONDS
  const expiresAt = new Date(now.getTime() + tokenExpiration * 1000)

  await usersSessionStore.add({
    payload: req.payload,
    req,
    user: { ...user, hash: user.hash ?? null },
    session: { id: sid, createdAt: now, expiresAt },
  })

  const fieldsToSign = getFieldsToSign({
    collectionConfig,
    email: user.email,
    sid,
    user: { ...user, collection: 'users' },
  })
  return jwtSign({
    fieldsToSign,
    secret: req.payload.secret,
    tokenExpiration,
  })
}

const signedInAnswer = async (req: PayloadRequest, user: User): Promise<Response> => {
  const { token, exp } = await mintSessionForUser(req, user)
  const identities = await readUserIdentities(req.payload, user.id)
  return answer(
    {
      token,
      exp,
      user: {
        id: user.id,
        email: user.email,
        name: user.name ?? null,
        role: user.role,
        status: user.status,
        _verified: user._verified === true,
        plan: user.plan,
        hasPassword: user.hasPassword !== false,
        identities,
      },
    },
    200,
  )
}

const oauthLogin: Endpoint = {
  path: '/oauth-login',
  method: 'post',
  handler: async (req) => {
    if (!(await carriesFrontDoorSecret(req.headers))) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }
    await addDataAndFileToRequest(req)
    const parsed = parseOAuthInput(req.data as Record<string, unknown> | undefined)
    if (typeof parsed === 'string') {
      return refusal(parsed, BAD_REQUEST)
    }
    const resolved = await resolveOAuthUser(req, parsed)
    if (resolved instanceof Response) {
      return resolved
    }
    return signedInAnswer(req, resolved)
  },
}

/**
 * The second step of a sign-in whose first step, of whichever kind, was right. The session store
 * checks the code, as it does for every sign-in; the challenge only says whose code it is.
 */
const twoStepLogin: Endpoint = {
  path: '/two-step-login',
  method: 'post',
  handler: async (req) => {
    if (!(await carriesFrontDoorSecret(req.headers))) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }
    await addDataAndFileToRequest(req)
    const data = req.data as Record<string, unknown> | undefined
    const challenge = await openChallenge(req.payload, textField(data, 'challenge'))
    const user = challenge === null ? null : await findUserById(req, challenge.userId)
    if (user === null || (await sha256Hex(user.hash ?? '')) !== challenge?.hashDigest) {
      throw challengeExpired()
    }
    if (user.status === 'suspended') {
      throw accountSuspended()
    }
    req.context[TWO_STEP_CODE] = textField(data, 'code')
    return signedInAnswer(req, user)
  },
}

export { oauthLogin, twoStepLogin }
