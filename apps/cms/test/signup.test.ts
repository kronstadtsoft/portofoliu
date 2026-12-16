import { FRONT_DOOR_HEADER } from '@portfolio/shared'
import type { Endpoint, PayloadRequest, Where } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { completeSignup, linkAddress, register, resendVerification } from '../src/auth/signup'
import { matches } from './fakes/payload'

const SECRET = 'front-door-secret-for-tests'

const NOW = new Date('2026-10-17T12:00:00.000Z')

const minutesAgo = (minutes: number): string =>
  new Date(NOW.getTime() - minutes * 60_000).toISOString()

interface Person {
  id: number
  email: string
  status?: string
  _verified?: boolean
  _verificationToken?: string | null
  verificationRequestedAt?: string | null
  resetPasswordToken?: string | null
  resetPasswordExpiration?: string | null
}

interface World {
  readonly people: Person[]
  readonly created: Record<string, unknown>[]
  readonly updated: Record<string, unknown>[]
  readonly mailed: string[]
  readonly subjects: string[]
  members: number
}

const world = (people: Person[] = [], members = 0): World => ({
  people,
  created: [],
  updated: [],
  mailed: [],
  subjects: [],
  members,
})

const request = (state: World, body: Record<string, unknown>, frontDoor = true): PayloadRequest => {
  const payload = {
    count: () => Promise.resolve({ totalDocs: state.members }),
    find: () =>
      Promise.resolve({ docs: [{ id: 1, email: 'owner@portofoliu.app', role: 'owner' }] }),
    create: (args: { data: Record<string, unknown> }) => {
      state.created.push(args.data)
      return Promise.resolve({ id: 99, ...args.data })
    },
    db: {
      findOne: (args: { where: Where }) =>
        Promise.resolve(state.people.find((person) => matches(person, args.where)) ?? null),
      updateOne: (args: { data: Record<string, unknown> }) => {
        state.updated.push(args.data)
        return Promise.resolve(null)
      },
    },
    logger: { error: () => undefined },
    sendEmail: (message: { to: string; subject: string }) => {
      state.mailed.push(message.to)
      state.subjects.push(message.subject)
      return Promise.resolve()
    },
    update: (args: { id: number; data: Record<string, unknown> }) => {
      state.updated.push({ id: args.id, ...args.data })
      const person = state.people.find((candidate) => candidate.id === args.id)
      if (person !== undefined) {
        Object.assign(person, args.data)
      }
      return Promise.resolve({ ...person })
    },
  }
  const headers = new Headers(frontDoor ? { [FRONT_DOOR_HEADER]: SECRET } : {})
  return { context: {}, data: body, headers, payload, user: null } as unknown as PayloadRequest
}

const call = async (endpoint: Endpoint, req: PayloadRequest) => {
  const response = await endpoint.handler(req)
  return { body: (await response.json()) as Record<string, unknown>, status: response.status }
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
  it('creates an active member with an unusable password and stamps the link time', async () => {
    const state = world()

    const { status } = await call(register, request(state, { email: ' Ana@E2E.invalid ' }))

    expect(status).toBe(200)
    expect(state.created).toHaveLength(1)
    expect(state.created[0]).toMatchObject({
      email: 'ana@e2e.invalid',
      role: 'member',
      status: 'active',
      verificationRequestedAt: NOW.toISOString(),
    })
    expect(String(state.created[0]?.['password'])).toMatch(/^[0-9a-f]{64}$/)
  })

  it('answers "full" and creates nothing once the member cap is reached', async () => {
    const state = world([], 150)

    const { body, status } = await call(register, request(state, { email: 'ana@e2e.invalid' }))

    expect(status).toBe(409)
    expect(body).toMatchObject({ errors: [{ data: { code: 'registration-full' } }] })
    expect(state.created).toEqual([])
  })

  it('answers "full" for a known address too, so a full door discloses no member', async () => {
    const state = world([{ id: 4, email: 'ana@e2e.invalid', _verified: true }], 150)

    const { status } = await call(register, request(state, { email: 'ana@e2e.invalid' }))

    expect(status).toBe(409)
    expect(state.mailed).toEqual([])
  })

  it('sends a confirmed address nothing and answers the same as for a new one', async () => {
    const state = world([{ id: 4, email: 'ana@e2e.invalid', _verified: true }])

    const { status } = await call(register, request(state, { email: 'ana@e2e.invalid' }))

    expect(status).toBe(200)
    expect(state.mailed).toEqual([])
    expect(state.created).toEqual([])
  })

  it('sends an unconfirmed address no second link within ten minutes', async () => {
    const state = world([
      { id: 4, email: 'ana@e2e.invalid', _verified: false, verificationRequestedAt: minutesAgo(9) },
    ])

    await call(register, request(state, { email: 'ana@e2e.invalid' }))

    expect(state.mailed).toEqual([])
  })

  it('sends an unconfirmed address a fresh link after ten minutes', async () => {
    const state = world([
      {
        id: 4,
        email: 'ana@e2e.invalid',
        _verified: false,
        verificationRequestedAt: minutesAgo(11),
      },
    ])

    await call(register, request(state, { email: 'ana@e2e.invalid' }))

    expect(state.mailed).toEqual(['ana@e2e.invalid'])
    expect(state.updated[0]).toMatchObject({ verificationRequestedAt: NOW.toISOString() })
  })

  it('refuses an address that is not one', async () => {
    const state = world()

    const { status } = await call(register, request(state, { email: 'not-an-address' }))

    expect(status).toBe(400)
    expect(state.created).toEqual([])
  })

  it('refuses a caller that is not the web app', async () => {
    const state = world()

    const { status } = await call(register, request(state, { email: 'ana@e2e.invalid' }, false))

    expect(status).toBe(403)
    expect(state.created).toEqual([])
  })
})

describe('completing a signup from the link', () => {
  const waiting = (sentMinutesAgo: number): Person => ({
    id: 4,
    email: 'ana@e2e.invalid',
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
    expect(body).toEqual({ email: 'ana@e2e.invalid' })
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
    expect(state.subjects).toEqual(['New account: ana@e2e.invalid'])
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

  it('refuses a short password before it looks the link up', async () => {
    const state = world([waiting(30)])

    const { status } = await call(
      completeSignup,
      request(state, { token: 'token-4', password: 'short' }),
    )

    expect(status).toBe(400)
    expect(state.updated).toEqual([])
  })
})

describe('reading the address a link belongs to', () => {
  const minutesAhead = (minutes: number): string => minutesAgo(-minutes)

  const people = (): Person[] => [
    {
      id: 4,
      email: 'ana@e2e.invalid',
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
    expect(body).toEqual({ email: 'ana@e2e.invalid' })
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
    expect(JSON.stringify(body)).not.toContain('ana@e2e.invalid')
  })
})

describe('asking for a new link', () => {
  it('honours the same ten-minute cooldown as registration', async () => {
    const state = world([
      { id: 4, email: 'ana@e2e.invalid', _verified: false, verificationRequestedAt: minutesAgo(3) },
    ])

    const { status } = await call(resendVerification, request(state, { email: 'ana@e2e.invalid' }))

    expect(status).toBe(200)
    expect(state.mailed).toEqual([])
  })
})
