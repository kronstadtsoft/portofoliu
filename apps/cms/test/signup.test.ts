import { FRONT_DOOR_HEADER } from '@portfolio/shared'
import type { Endpoint, PayloadRequest, Where } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  completeSignup,
  linkAddress,
  register,
  requestReset,
  resendVerification,
} from '../src/auth/signup'
import { Users } from '../src/collections/Users'
import { matches } from './fakes/payload'

const SECRET = 'front-door-secret-for-tests'

const NOW = new Date('2026-10-17T12:00:00.000Z')

const minutesAgo = (minutes: number): string =>
  new Date(NOW.getTime() - minutes * 60_000).toISOString()

const inMinutes = (minutes: number): string =>
  new Date(NOW.getTime() + minutes * 60_000).toISOString()

interface Person {
  id: number
  email: string
  status?: string
  _verified?: boolean
  _verificationToken?: string | null
  verificationRequestedAt?: string | null
  resetPasswordToken?: string | null
  resetPasswordExpiration?: string | null
  resetPasswordRequestedAt?: string | null
  name?: string | null
}

interface World {
  readonly people: Person[]
  readonly updated: Record<string, unknown>[]
  readonly mailed: string[]
  readonly subjects: string[]
  readonly texts: string[]
  readonly created: Record<string, unknown>[]
  members: number
  failAfterSave?: boolean
}

const world = (people: Person[] = [], members = 0): World => ({
  people,
  created: [],
  updated: [],
  mailed: [],
  subjects: [],
  texts: [],
  members,
})

const request = (state: World, body: Record<string, unknown>, frontDoor = true): PayloadRequest => {
  const payload = {
    count: () => Promise.resolve({ totalDocs: state.members }),
    find: (args: { where?: Where }) =>
      Promise.resolve({
        docs: [
          { id: 1, email: 'owner@portofoliu.app', role: 'owner', status: 'active' },
          { id: 2, email: 'suspended-owner@portofoliu.app', role: 'owner', status: 'suspended' },
        ].filter((owner) => matches(owner, args.where)),
      }),
    create: (args: { data: Record<string, unknown>; disableVerificationEmail?: boolean }) => {
      state.created.push({ ...args.data, disableVerificationEmail: args.disableVerificationEmail })
      state.people.push({ id: 99, ...(args.data as { email: string }) })
      return Promise.resolve({ id: 99, ...args.data })
    },
    db: {
      findOne: (args: { where: Where }) =>
        Promise.resolve(state.people.find((person) => matches(person, args.where)) ?? null),
      // As the adapter does: with no id, the write is conditional on `where`.
      updateOne: (args: { id?: number; data: Record<string, unknown>; where?: Where }) => {
        const person = state.people.find((candidate) =>
          args.id === undefined ? matches(candidate, args.where) : candidate.id === args.id,
        )
        if (person === undefined) {
          return Promise.resolve(null)
        }
        state.updated.push(args.data)
        Object.assign(person, args.data)
        return Promise.resolve({ ...person })
      },
    },
    logger: { error: () => undefined },
    sendEmail: (message: { to: string; subject: string; text?: string }) => {
      state.mailed.push(message.to)
      state.subjects.push(message.subject)
      state.texts.push(message.text ?? '')
      return Promise.resolve()
    },
    // Payload's update as the patch leaves it: the afterChange hooks run once the row is written,
    // and a failed sign-out after the write is thrown only after them.
    update: async (args: {
      id: number
      context?: Record<string, unknown>
      data: Record<string, unknown>
    }) => {
      state.updated.push({ id: args.id, ...args.data })
      const person = state.people.find((candidate) => candidate.id === args.id)
      const previousDoc = { ...person }
      if (person !== undefined) {
        Object.assign(person, args.data)
      }
      Object.assign(req.context, args.context)
      for (const hook of Users.hooks?.afterChange ?? []) {
        await hook({
          collection: Users,
          context: req.context,
          data: args.data,
          doc: { ...person },
          operation: 'update',
          previousDoc,
          req,
        } as never)
      }
      if (state.failAfterSave) {
        throw new Error('D1 is unavailable')
      }
      return { ...person }
    },
  }
  const headers = new Headers(frontDoor ? { [FRONT_DOOR_HEADER]: SECRET } : {})
  const req = {
    context: {},
    data: body,
    headers,
    payload,
    user: null,
  } as unknown as PayloadRequest
  return req
}

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn += 1) {
    await Promise.resolve()
  }
}

// Each endpoint answers first and does its address-dependent work after the response.
const call = async (endpoint: Endpoint, req: PayloadRequest) => {
  const response = await endpoint.handler(req)
  const answer = {
    body: (await response.json()) as Record<string, unknown>,
    status: response.status,
  }
  await settle()
  return answer
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.stubEnv('SIGNUP_SECRET', SECRET)
  vi.stubEnv('MEMBER_CAP', '150')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('registering an address', () => {
  it('creates an active member with an unusable password and mails the set-password link', async () => {
    const state = world()

    const { status } = await call(register, request(state, { email: ' Ana@QA.Portofoliu.app ' }))

    expect(status).toBe(200)
    expect(state.created).toHaveLength(1)
    expect(state.created[0]).toMatchObject({
      email: 'ana@qa.portofoliu.app',
      role: 'member',
      status: 'active',
      disableVerificationEmail: true,
    })
    expect(String(state.created[0]?.['password'])).toMatch(/^[0-9a-f]{64}$/)
    expect(state.subjects).toEqual(['Set your Portofoliu password'])
    expect(state.texts[0]).toMatch(/Set your password: https:\/\/portofoliu\.app\/verify\?token=/)
    expect(state.updated[0]).toMatchObject({ verificationRequestedAt: NOW.toISOString() })
  })

  it('carries an assistant connection request in the link, and nothing else', async () => {
    const connect = world()
    const elsewhere = world()

    await call(
      register,
      request(connect, { email: 'ana@qa.portofoliu.app', next: '/connect?ask=abc.def-1_2' }),
    )
    await call(
      register,
      request(elsewhere, { email: 'ana@qa.portofoliu.app', next: 'https://evil.example/x' }),
    )

    expect(connect.texts[0]).toContain('next=%2Fconnect%3Fask%3Dabc.def-1_2')
    expect(elsewhere.texts[0]).not.toContain('next=')
  })

  it('answers "full" and creates nothing once the member cap is reached', async () => {
    const state = world([], 150)

    const { body, status } = await call(
      register,
      request(state, { email: 'ana@qa.portofoliu.app' }),
    )

    expect(status).toBe(409)
    expect(body).toMatchObject({ errors: [{ data: { code: 'registration-full' } }] })
    expect(state.created).toEqual([])
  })

  it('answers "full" for a known address too, so a full door discloses no member', async () => {
    const state = world([{ id: 4, email: 'ana@qa.portofoliu.app', _verified: true }], 150)

    const { status } = await call(register, request(state, { email: 'ana@qa.portofoliu.app' }))

    expect(status).toBe(409)
    expect(state.mailed).toEqual([])
  })

  it('tells a confirmed address it already has a membership, and answers as for a new one', async () => {
    const state = world([{ id: 4, email: 'ana@qa.portofoliu.app', _verified: true }])

    const { body, status } = await call(
      register,
      request(state, { email: 'ana@qa.portofoliu.app' }),
    )

    expect(status).toBe(200)
    expect(body).toEqual({ message: 'Success' })
    expect(state.subjects).toEqual(['You already have a Portofoliu membership'])
    expect(state.created).toEqual([])
  })

  it('sends a confirmed address that reminder once every ten minutes', async () => {
    const state = world([
      {
        id: 4,
        email: 'ana@qa.portofoliu.app',
        _verified: true,
        verificationRequestedAt: minutesAgo(4),
      },
    ])

    await call(register, request(state, { email: 'ana@qa.portofoliu.app' }))

    expect(state.mailed).toEqual([])
  })

  it('sends an unconfirmed address no second link within ten minutes', async () => {
    const state = world([
      {
        id: 4,
        email: 'ana@qa.portofoliu.app',
        _verified: false,
        verificationRequestedAt: minutesAgo(9),
      },
    ])

    await call(register, request(state, { email: 'ana@qa.portofoliu.app' }))

    expect(state.mailed).toEqual([])
  })

  it('sends an unconfirmed address a fresh link after ten minutes', async () => {
    const state = world([
      {
        id: 4,
        email: 'ana@qa.portofoliu.app',
        _verified: false,
        verificationRequestedAt: minutesAgo(11),
      },
    ])

    await call(register, request(state, { email: 'ana@qa.portofoliu.app' }))

    expect(state.mailed).toEqual(['ana@qa.portofoliu.app'])
    expect(state.updated[0]).toMatchObject({ verificationRequestedAt: NOW.toISOString() })
  })

  it('writes only the new link and its time, so a stranger signing up cannot undo a member', async () => {
    const stale = { hash: 'the hash before a password change', status: 'active', name: 'Ana' }
    const unconfirmed = { id: 4, email: 'ana@qa.portofoliu.app', _verified: false, ...stale }
    const confirmed = { id: 5, email: 'bob@qa.portofoliu.app', _verified: true, ...stale }
    const state = world([unconfirmed, confirmed])

    await call(register, request(state, { email: 'ana@qa.portofoliu.app' }))
    await call(register, request(state, { email: 'bob@qa.portofoliu.app' }))

    expect(state.updated.map((data) => Object.keys(data).sort())).toEqual([
      ['_verificationToken', 'updatedAt', 'verificationRequestedAt'],
      ['updatedAt', 'verificationRequestedAt'],
    ])
  })

  it('refuses an address that is not one, or that can never receive mail', async () => {
    for (const email of ['not-an-address', 'ana@e2e.invalid', 'ana@example.com']) {
      const state = world()

      const { status } = await call(register, request(state, { email }))

      expect(status).toBe(400)
      expect(state.created).toEqual([])
    }
  })

  it('refuses a caller that is not the web app', async () => {
    const state = world()

    const { status } = await call(
      register,
      request(state, { email: 'ana@qa.portofoliu.app' }, false),
    )

    expect(status).toBe(403)
    expect(state.created).toEqual([])
  })
})

describe('completing a signup from the link', () => {
  const waiting = (sentMinutesAgo: number): Person => ({
    id: 4,
    email: 'ana@qa.portofoliu.app',
    status: 'active',
    _verified: false,
    _verificationToken: 'token-4',
    verificationRequestedAt: minutesAgo(sentMinutesAgo),
  })

  it('sets the password, confirms the address and spends the link', async () => {
    const state = world([waiting(30)])

    const { body, status } = await call(
      completeSignup,
      request(state, { token: 'token-4', password: 'a long enough password', name: 'Ana' }),
    )

    expect(status).toBe(200)
    expect(body).toEqual({ email: 'ana@qa.portofoliu.app' })
    expect(state.updated).toEqual([
      {
        id: 4,
        password: 'a long enough password',
        _verified: true,
        _verificationToken: null,
        name: 'Ana',
      },
    ])
  })

  it('tells the owner once, and not again when the same link comes back', async () => {
    const state = world([waiting(30)])
    const body = { token: 'token-4', password: 'a long enough password' }

    const first = await call(completeSignup, request(state, body))
    const second = await call(completeSignup, request(state, body))

    expect(first.status).toBe(200)
    expect(second.body).toMatchObject({ errors: [{ data: { code: 'link-invalid' } }] })
    expect(state.subjects).toEqual(['New membership: ana@qa.portofoliu.app'])
    expect(state.mailed).toEqual(['owner@portofoliu.app'])
  })

  it('still tells the owner when the save fails after the account was confirmed', async () => {
    const state = { ...world([waiting(30)]), failAfterSave: true }

    await expect(
      completeSignup.handler(
        request(state, { token: 'token-4', password: 'a long enough password' }),
      ),
    ).rejects.toThrow('D1 is unavailable')
    await settle()

    expect(state.mailed).toEqual(['owner@portofoliu.app'])
  })

  it('tells the owner nothing when the account using the link is suspended', async () => {
    const state = world([{ ...waiting(30), status: 'suspended' } as Person])

    await call(
      completeSignup,
      request(state, { token: 'token-4', password: 'a long enough password' }),
    )

    expect(state.subjects).toEqual([])
  })

  it('refuses a link older than a day and changes nothing', async () => {
    const state = world([waiting(24 * 60 + 1)])

    const { body, status } = await call(
      completeSignup,
      request(state, { token: 'token-4', password: 'a long enough password' }),
    )

    expect(status).toBe(410)
    expect(body).toMatchObject({ errors: [{ data: { code: 'link-expired' } }] })
    expect(state.updated).toEqual([])
  })

  it('refuses a token that matches no account', async () => {
    const state = world([waiting(30)])

    const { body, status } = await call(
      completeSignup,
      request(state, { token: 'guessed', password: 'a long enough password' }),
    )

    expect(status).toBe(400)
    expect(body).toMatchObject({ errors: [{ data: { code: 'link-invalid' } }] })
  })

  it('refuses a short password and changes nothing', async () => {
    const state = world([waiting(30)])

    const { status } = await call(
      completeSignup,
      request(state, { token: 'token-4', password: 'short' }),
    )

    expect(status).toBe(400)
    expect(state.updated).toEqual([])
  })

  it('refuses a password built from the address the link belongs to, and says so', async () => {
    const state = world([waiting(30)])

    const { body, status } = await call(
      completeSignup,
      request(state, { token: 'token-4', password: 'ana@qa.portofoliu.app!' }),
    )

    expect(status).toBe(400)
    expect(body).toMatchObject({ errors: [{ message: expect.stringMatching(/email address/) }] })
    expect(state.updated).toEqual([])
  })
})

describe('reading the address a link belongs to', () => {
  const minutesAhead = (minutes: number): string => minutesAgo(-minutes)

  const people = (): Person[] => [
    {
      id: 4,
      email: 'ana@qa.portofoliu.app',
      _verified: false,
      _verificationToken: 'signup-4',
      verificationRequestedAt: minutesAgo(30),
    },
    {
      id: 5,
      email: 'bob@e2e.invalid',
      _verified: true,
      resetPasswordToken: 'reset-5',
      resetPasswordExpiration: minutesAhead(20),
    },
    {
      id: 6,
      email: 'cy@e2e.invalid',
      _verified: true,
      resetPasswordToken: 'reset-6',
      resetPasswordExpiration: minutesAgo(1),
    },
  ]

  it('answers the address of a signup link that still works, and changes nothing', async () => {
    const state = world(people())

    const { body, status } = await call(
      linkAddress,
      request(state, { purpose: 'signup', token: 'signup-4' }),
    )

    expect(status).toBe(200)
    expect(body).toEqual({ email: 'ana@qa.portofoliu.app' })
    expect(state.updated).toEqual([])
  })

  it('answers the address of a reset link that has not expired', async () => {
    const { body, status } = await call(
      linkAddress,
      request(world(people()), { purpose: 'reset', token: 'reset-5' }),
    )

    expect(status).toBe(200)
    expect(body).toEqual({ email: 'bob@e2e.invalid' })
  })

  it('refuses a reset link past its hour', async () => {
    const { body, status } = await call(
      linkAddress,
      request(world(people()), { purpose: 'reset', token: 'reset-6' }),
    )

    expect(status).toBe(400)
    expect(body).toMatchObject({ errors: [{ data: { code: 'link-invalid' } }] })
  })

  it('refuses a signup link older than a day', async () => {
    const stale = { ...people()[0], verificationRequestedAt: minutesAgo(24 * 60 + 1) } as Person

    const { body, status } = await call(
      linkAddress,
      request(world([stale]), { purpose: 'signup', token: 'signup-4' }),
    )

    expect(status).toBe(410)
    expect(body).toMatchObject({ errors: [{ data: { code: 'link-expired' } }] })
  })

  it('does not read a signup token as a reset token, or the reverse', async () => {
    const asReset = await call(
      linkAddress,
      request(world(people()), { purpose: 'reset', token: 'signup-4' }),
    )
    const asSignup = await call(
      linkAddress,
      request(world(people()), { purpose: 'signup', token: 'reset-5' }),
    )

    expect(asReset.status).toBe(400)
    expect(asSignup.status).toBe(400)
  })

  it('refuses an empty token without matching an account whose token is empty', async () => {
    const blank: Person = {
      id: 7,
      email: 'dee@e2e.invalid',
      _verified: false,
      _verificationToken: '',
      verificationRequestedAt: minutesAgo(30),
      resetPasswordToken: '',
      resetPasswordExpiration: minutesAhead(20),
    }

    const asReset = await call(
      linkAddress,
      request(world([blank]), { purpose: 'reset', token: '' }),
    )
    const asSignup = await call(
      linkAddress,
      request(world([blank]), { purpose: 'signup', token: '' }),
    )

    expect(asReset.status).toBe(400)
    expect(asSignup.status).toBe(400)
  })

  it('refuses a purpose it does not know', async () => {
    const { status } = await call(
      linkAddress,
      request(world(people()), { purpose: 'verify', token: 'signup-4' }),
    )

    expect(status).toBe(400)
  })

  it('refuses a caller that is not the web app', async () => {
    const { body, status } = await call(
      linkAddress,
      request(world(people()), { purpose: 'signup', token: 'signup-4' }, false),
    )

    expect(status).toBe(403)
    expect(JSON.stringify(body)).not.toContain('ana@qa.portofoliu.app')
  })
})

describe('asking for a new link', () => {
  it('honours the same ten-minute cooldown as registration', async () => {
    const state = world([
      {
        id: 4,
        email: 'ana@qa.portofoliu.app',
        _verified: false,
        verificationRequestedAt: minutesAgo(3),
      },
    ])

    const { status } = await call(
      resendVerification,
      request(state, { email: 'ana@qa.portofoliu.app' }),
    )

    expect(status).toBe(200)
    expect(state.mailed).toEqual([])
  })
})

describe('asking for a reset link', () => {
  it('mails a confirmed member a one-hour reset link, with a plain-text part', async () => {
    const state = world([{ id: 4, email: 'ana@qa.portofoliu.app', _verified: true }])

    const { status } = await call(requestReset, request(state, { email: 'ANA@qa.portofoliu.app' }))

    expect(status).toBe(200)
    expect(state.subjects).toEqual(['Reset your Portofoliu password'])
    const token = state.people[0]?.resetPasswordToken
    expect(token).toMatch(/^[0-9a-f]{40}$/)
    expect(state.texts[0]).toContain(`https://portofoliu.app/reset-password?token=${token}`)
    expect(state.people[0]?.resetPasswordExpiration).toBe(inMinutes(60))
  })

  it('mails a signup that never set its password the set-password link instead', async () => {
    const state = world([
      {
        id: 4,
        email: 'ana@qa.portofoliu.app',
        _verified: false,
        verificationRequestedAt: minutesAgo(30),
      },
    ])

    await call(requestReset, request(state, { email: 'ana@qa.portofoliu.app' }))

    expect(state.subjects).toEqual(['Set your Portofoliu password'])
  })

  const holder = (fields: Partial<Person>): Person => ({
    id: 4,
    email: 'ana@qa.portofoliu.app',
    _verified: true,
    resetPasswordToken: 'first-token',
    ...fields,
  })

  it('sends no second reset mail within ten minutes of the last', async () => {
    const state = world([
      holder({ resetPasswordExpiration: inMinutes(55), resetPasswordRequestedAt: minutesAgo(9) }),
    ])

    await call(requestReset, request(state, { email: 'ana@qa.portofoliu.app' }))

    expect(state.mailed).toEqual([])
    expect(state.updated).toEqual([])
  })

  it('sends the link that still works again, with the minutes it truly has left', async () => {
    const state = world([
      holder({ resetPasswordExpiration: inMinutes(38), resetPasswordRequestedAt: minutesAgo(22) }),
    ])

    await call(requestReset, request(state, { email: 'ana@qa.portofoliu.app' }))

    expect(state.texts[0]).toContain('/reset-password?token=first-token')
    expect(state.texts[0]).toContain('stops working 38 minutes from now')
    expect(state.people[0]?.resetPasswordExpiration).toBe(inMinutes(38))
    expect(state.updated).toEqual([{ resetPasswordRequestedAt: NOW.toISOString() }])
  })

  it('never keeps a link alive past the hour it was issued for, however often it is asked for', async () => {
    const state = world([
      holder({ resetPasswordExpiration: inMinutes(40), resetPasswordRequestedAt: minutesAgo(20) }),
    ])
    const ask = () => call(requestReset, request(state, { email: 'ana@qa.portofoliu.app' }))

    for (let round = 0; round < 6; round += 1) {
      await ask()
      vi.setSystemTime(new Date(Date.now() + 11 * 60_000))
    }

    expect(state.people[0]?.resetPasswordExpiration).not.toBe(inMinutes(40))
    expect(state.texts.filter((text) => text.includes('token=first-token'))).toHaveLength(3)
    expect(state.texts.at(-1)).toContain(`token=${state.people[0]?.resetPasswordToken}`)
    expect(state.people[0]?.resetPasswordToken).not.toBe('first-token')
  })

  it('issues a new link when too little of the old one is left to use', async () => {
    const state = world([
      holder({ resetPasswordExpiration: inMinutes(14), resetPasswordRequestedAt: minutesAgo(46) }),
    ])

    await call(requestReset, request(state, { email: 'ana@qa.portofoliu.app' }))

    expect(state.texts[0]).toContain(`/reset-password?token=${state.people[0]?.resetPasswordToken}`)
    expect(state.people[0]?.resetPasswordToken).not.toBe('first-token')
    expect(state.texts[0]).toContain('stops working 60 minutes from now')
  })

  it('issues a new link once the last one has expired', async () => {
    const state = world([
      {
        id: 4,
        email: 'ana@qa.portofoliu.app',
        _verified: true,
        resetPasswordToken: 'first-token',
        resetPasswordExpiration: minutesAgo(1),
      },
    ])

    await call(requestReset, request(state, { email: 'ana@qa.portofoliu.app' }))

    expect(state.texts[0]).toContain(`/reset-password?token=${state.people[0]?.resetPasswordToken}`)
    expect(state.people[0]?.resetPasswordToken).not.toBe('first-token')
  })

  it('sends nothing when the address was replaced after the account was found by it', async () => {
    for (const fields of [{}, { resetPasswordExpiration: inMinutes(38) }]) {
      const state = world([holder({ ...fields, resetPasswordRequestedAt: minutesAgo(22) })])
      const req = request(state, { email: 'ana@qa.portofoliu.app' })
      const { findOne } = req.payload.db
      req.payload.db.findOne = (async (args: never) => {
        const found = structuredClone(await findOne(args))
        Object.assign(state.people[0] ?? {}, { email: 'ana@new.portofoliu.app' })
        return found
      }) as typeof findOne

      await call(requestReset, req)

      expect(state.mailed).toEqual([])
      expect(state.people[0]?.resetPasswordToken).toBe('first-token')
    }
  })

  it('answers an unknown address exactly as a known one', async () => {
    const known = await call(
      requestReset,
      request(world([{ id: 4, email: 'ana@qa.portofoliu.app', _verified: true }]), {
        email: 'ana@qa.portofoliu.app',
      }),
    )
    const unknown = await call(
      requestReset,
      request(world(), { email: 'nobody@qa.portofoliu.app' }),
    )

    expect(unknown).toEqual(known)
  })
})
