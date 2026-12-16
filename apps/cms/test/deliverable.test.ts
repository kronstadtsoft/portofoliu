import type { PayloadRequest } from 'payload'
import { describe, expect, it } from 'vitest'
import {
  isUndeliverableAddress,
  refuseUndeliverableAddress,
  UNDELIVERABLE_ADDRESS_MESSAGE,
} from '../src/email/deliverable'
import type { User } from '../src/payload-types'

type Actor = Pick<User, 'id' | 'role' | 'status'> | null

type HookArgs = Parameters<typeof refuseUndeliverableAddress>[0]

const admin: Actor = { id: 9, role: 'owner', status: 'active' } as Actor

const member: Actor = { id: 2, role: 'member', status: 'active' } as Actor

const run = (user: Actor, email: string, originalDoc?: Partial<User>) =>
  refuseUndeliverableAddress({
    data: { email },
    operation: originalDoc === undefined ? 'create' : 'update',
    originalDoc,
    req: { user } as unknown as PayloadRequest,
  } as unknown as HookArgs)

describe('isUndeliverableAddress', () => {
  it('knows the reserved domains from the ones that carry mail', () => {
    expect(isUndeliverableAddress('someone@example.com')).toBe(true)
    expect(isUndeliverableAddress('someone@e2e.invalid')).toBe(true)
    expect(isUndeliverableAddress('SOMEONE@Example.NET')).toBe(true)
    expect(isUndeliverableAddress('someone@gmail.com')).toBe(false)
    expect(isUndeliverableAddress('someone@example.company.co.uk')).toBe(false)
  })
})

describe('refuseUndeliverableAddress', () => {
  it('tells a signing-up human that the address can never be reached', () => {
    expect(() => run(null, 'typo@example.com')).toThrow(UNDELIVERABLE_ADDRESS_MESSAGE)
  })

  it('refuses a member moving to an address that goes nowhere', () => {
    expect(() => run(member, 'typo@example.com', { email: 'real@gmail.com' })).toThrow(
      UNDELIVERABLE_ADDRESS_MESSAGE,
    )
  })

  it('lets an address that can receive mail through', () => {
    expect(() => run(null, 'real@gmail.com')).not.toThrow()
  })

  it('leaves an update that does not touch the address alone', () => {
    expect(() => run(member, 'kept@e2e.invalid', { email: 'kept@e2e.invalid' })).not.toThrow()
  })

  it('lets the owner place a reserved address on purpose, which the e2e suite needs', () => {
    expect(() => run(admin, 'e2e-tenant@e2e.invalid')).not.toThrow()
  })
})
