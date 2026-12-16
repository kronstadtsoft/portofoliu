import { APP_SURFACE_HEADER, MEMBER_SURFACE } from '@portfolio/shared'
import type { PayloadRequest } from 'payload'
import { describe, expect, it } from 'vitest'
import { normaliseOwner, stampOwner } from '../src/fields/owner'
import type { User } from '../src/payload-types'

const ALICE = 1

const BOB = 2

type Actor = Pick<User, 'id' | 'role' | 'status'> | null

type HookArgs = Parameters<typeof normaliseOwner>[0]

type StampArgs = Parameters<typeof stampOwner>[0]

const direct = (user: Actor): PayloadRequest =>
  ({ headers: new Headers(), user }) as unknown as PayloadRequest

const fromApp = (user: Actor): PayloadRequest =>
  ({
    headers: new Headers({ [APP_SURFACE_HEADER]: MEMBER_SURFACE }),
    user,
  }) as unknown as PayloadRequest

const bob: Actor = { id: BOB, role: 'member', status: 'active' } as Actor

const admin: Actor = { id: 9, role: 'owner', status: 'active' } as Actor

const machine: Actor = { id: 8, role: 'agent', status: 'active' } as Actor

const through = (
  req: PayloadRequest,
  data: Record<string, unknown>,
  originalDoc?: Record<string, unknown>,
) =>
  normaliseOwner({
    data,
    operation: originalDoc === undefined ? 'create' : 'update',
    originalDoc,
    req,
  } as unknown as HookArgs) as Record<string, unknown>

const run = (user: Actor, data: Record<string, unknown>, originalDoc?: Record<string, unknown>) =>
  through(direct(user), data, originalDoc)

const stamp = (req: PayloadRequest, data: Record<string, unknown>) =>
  stampOwner({ data, operation: 'create', req } as unknown as StampArgs) as Record<string, unknown>

describe('normaliseOwner', () => {
  it('drops an owner a member invented on create', () => {
    const data = run(bob, { name: 'Borrowed', owner: ALICE })

    expect('owner' in data).toBe(false)
    expect(data['name']).toBe('Borrowed')
  })

  it('pins an update back to the owner the stored row already has', () => {
    const data = run(bob, { name: 'Borrowed', owner: ALICE }, { id: 10, owner: BOB })

    expect(data['owner']).toBe(BOB)
  })

  it('resolves an owner the store returned as a populated relationship', () => {
    const data = run(
      bob,
      { owner: ALICE },
      { id: 10, owner: { id: BOB, email: 'bob@example.org' } },
    )

    expect(data['owner']).toBe(BOB)
  })

  it('leaves a members own owner alone', () => {
    const data = run(bob, { name: 'Mine', owner: BOB }, { id: 10, owner: BOB })

    expect(data['owner']).toBe(BOB)
  })

  it('lets the owner and the machine identity place a row for anyone', () => {
    expect(run(admin, { owner: ALICE })['owner']).toBe(ALICE)
    expect(run(machine, { owner: ALICE })['owner']).toBe(ALICE)
  })

  it('leaves server-side provisioning, which carries no requester, untouched', () => {
    expect(run(null, { owner: ALICE })['owner']).toBe(ALICE)
  })

  it('drops an owner the admin named through the web app, where they act as a member', () => {
    expect('owner' in through(fromApp(admin), { name: 'Mine', owner: ALICE })).toBe(false)
  })

  it('pins the admins own web app update back to the row they already hold', () => {
    const data = through(fromApp(admin), { owner: ALICE }, { id: 10, owner: admin?.id })

    expect(data['owner']).toBe(admin?.id)
  })
})

describe('stampOwner', () => {
  it('honours an owner the payload admin named, and one the machine identity named', () => {
    expect(stamp(direct(admin), { owner: ALICE })['owner']).toBe(ALICE)
    expect(stamp(direct(machine), { owner: ALICE })['owner']).toBe(ALICE)
  })

  it('stamps the admins web app create with the admins own id', () => {
    expect(stamp(fromApp(admin), { owner: ALICE })['owner']).toBe(admin?.id)
  })

  it('stamps a members create with their own id', () => {
    expect(stamp(fromApp(bob), { owner: ALICE })['owner']).toBe(BOB)
  })
})
