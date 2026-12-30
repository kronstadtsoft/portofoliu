import { FRONT_DOOR_HEADER } from '@portfolio/shared'
import type { PayloadRequest } from 'payload'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { completeSignup } from '../src/auth/signup'
import { realPayload } from './fakes/payloadConfig'

const { payload, sqlite } = await realPayload()

const FRONT_DOOR = 'test-front-door-secret'
const TOKEN = 'signup-token-1'
const PASSWORD = 'a quiet ledger by the harbour'

interface SentEmail {
  readonly to: string
  readonly subject: string
}

const sent: SentEmail[] = []

vi.spyOn(payload, 'sendEmail').mockImplementation((message) => {
  sent.push({ to: String(message['to']), subject: String(message['subject']) })
  return Promise.resolve()
})
const errorLog = vi.spyOn(payload.logger, 'error')

const seedUser = (fields: {
  readonly name: string
  readonly email: string
  readonly role: 'owner' | 'member' | 'agent'
  readonly status: 'active' | 'suspended'
  readonly verified: 0 | 1
  readonly verificationToken?: string | null
}): void => {
  const now = new Date().toISOString()
  sqlite
    .prepare(
      `INSERT INTO users
         (name, email, role, status, plan, _verified, _verificationtoken,
          verification_requested_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'free', ?, ?, ?, ?, ?)`,
    )
    .run(
      fields.name,
      fields.email,
      fields.role,
      fields.status,
      fields.verified,
      fields.verificationToken ?? null,
      fields.verificationToken === undefined ? null : now,
      now,
      now,
    )
}

const finishSignup = async (): Promise<Response> => {
  const text = JSON.stringify({ token: TOKEN, password: PASSWORD, name: 'Ana' })
  const req = {
    body: text,
    context: {},
    headers: new Headers({
      'Content-Type': 'application/json',
      [FRONT_DOOR_HEADER]: FRONT_DOOR,
    }),
    method: 'POST',
    payload,
    text: () => Promise.resolve(text),
    user: null,
  } as unknown as PayloadRequest
  return (await completeSignup.handler(req)) as Response
}

afterAll(async () => {
  await payload.destroy()
  vi.unstubAllEnvs()
})

beforeEach(() => {
  sent.length = 0
  errorLog.mockClear()
  vi.stubEnv('SIGNUP_SECRET', FRONT_DOOR)
  sqlite.exec('DELETE FROM user_settings')
  sqlite.exec('DELETE FROM users_sessions')
  sqlite.exec('DELETE FROM users')
})

describe('new-account notices on signup completion', () => {
  it('emails only active owners and never leaks member details to suspended owners', async () => {
    seedUser({
      name: 'Active Owner',
      email: 'active.owner@qa.portofoliu.app',
      role: 'owner',
      status: 'active',
      verified: 1,
    })
    seedUser({
      name: 'Suspended Owner',
      email: 'suspended.owner@qa.portofoliu.app',
      role: 'owner',
      status: 'suspended',
      verified: 1,
    })
    seedUser({
      name: 'Existing Member',
      email: 'existing.member@qa.portofoliu.app',
      role: 'member',
      status: 'active',
      verified: 1,
    })
    seedUser({
      name: 'Agent',
      email: 'agent@qa.portofoliu.app',
      role: 'agent',
      status: 'active',
      verified: 1,
    })
    seedUser({
      name: 'Pending',
      email: 'ana@qa.portofoliu.app',
      role: 'member',
      status: 'active',
      verified: 0,
      verificationToken: TOKEN,
    })

    const response = await finishSignup()

    expect(response.status).toBe(200)
    expect(errorLog).not.toHaveBeenCalled()
    expect(sent).toEqual([
      {
        to: 'active.owner@qa.portofoliu.app',
        subject: 'New membership: ana@qa.portofoliu.app',
      },
    ])
  })

  it('sends no notice when every owner is suspended', async () => {
    seedUser({
      name: 'Suspended Owner',
      email: 'suspended.owner@qa.portofoliu.app',
      role: 'owner',
      status: 'suspended',
      verified: 1,
    })
    seedUser({
      name: 'Pending',
      email: 'ana@qa.portofoliu.app',
      role: 'member',
      status: 'active',
      verified: 0,
      verificationToken: TOKEN,
    })

    const response = await finishSignup()

    expect(response.status).toBe(200)
    expect(errorLog).not.toHaveBeenCalled()
    expect(sent).toEqual([])
  })
})
