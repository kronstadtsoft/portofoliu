import { logoutOperation, type Payload, refreshOperation } from 'payload'
import { addSessionToUser } from 'payload/shared'
import { describe, expect, it } from 'vitest'
import { config, HOUR, ledger, NEW, request } from './fakes/sessionLedger'

// Every test here interleaves a password change with one of Payload's session writes. Against an
// unpatched payload each fails: the session write puts the stale hash back, or drops a session
// another request added. If an upgrade drops the patch, these fail before anything ships.

describe('session writes touch only the session rows', () => {
  const signIn = (payload: ReturnType<typeof ledger>['payload'], user: object) =>
    addSessionToUser({
      collectionConfig: config(),
      payload: payload as unknown as Payload,
      req: request(payload, ''),
      user: { ...user, sessions: [] } as never,
    })

  it('a sign-in gets a session while the password it checked still stands', async () => {
    const { payload, row, sessions } = ledger()

    const { sid } = await signIn(payload, row)

    expect(sessions().map((s) => s.id)).toEqual([sid])
  })

  it('a sign-in that checked the password before it changed gets no session', async () => {
    const { payload, row, sessions } = ledger()
    const user = { ...row }
    Object.assign(row, NEW)

    await expect(signIn(payload, user)).rejects.toMatchObject({ status: 401 })

    expect(row).toMatchObject(NEW)
    expect(sessions()).toEqual([])
  })

  it('a sign-in to a suspended account gets no session, and the suspended answer', async () => {
    const { payload, row, sessions } = ledger()
    Object.assign(row, { status: 'suspended' })

    await expect(signIn(payload, row)).rejects.toMatchObject({ status: 403 })

    expect(sessions()).toEqual([])
  })

  it('a sign-in that read the account before it was suspended gets no session', async () => {
    const { payload, row, sessions } = ledger()
    const user = { ...row }
    Object.assign(row, { status: 'suspended' })

    await expect(signIn(payload, user)).rejects.toThrow()

    expect(sessions()).toEqual([])
  })

  it('a refresh that overlaps a password change keeps the new password', async () => {
    const { payload, row, seed, changePasswordMidway } = ledger()
    const now = Date.now()
    seed('a', new Date(now - HOUR), new Date(now + HOUR))
    changePasswordMidway()

    await refreshOperation({
      collection: { config: config() } as never,
      req: request(payload, 'a'),
    })

    expect(row).toMatchObject(NEW)
  })

  it('a sign-out that overlaps a password change keeps the new password', async () => {
    const { payload, row, seed, sessions, changePasswordMidway } = ledger()
    const now = Date.now()
    seed('a', new Date(now - HOUR), new Date(now + HOUR))
    seed('b', new Date(now - HOUR), new Date(now + HOUR))
    changePasswordMidway()

    await logoutOperation({
      collection: { config: config() } as never,
      req: request(payload, 'a'),
    })

    expect(row).toMatchObject(NEW)
    expect(sessions().map((s) => s.id)).toEqual(['b'])
  })

  it('a refresh does not drop a session that a sign-in added while it ran', async () => {
    const { payload, row, seed, sessions } = ledger()
    const now = Date.now()
    seed('a', new Date(now - HOUR), new Date(now + HOUR))
    const collectionConfig = config()
    const signedIn: { sid?: string | undefined } = {}
    payload.db.findOne = ((original) => () => {
      const snapshot = original()
      payload.db.findOne = original
      return addSessionToUser({
        collectionConfig,
        payload: payload as unknown as Payload,
        req: request(payload, ''),
        user: { ...row, sessions: [] } as never,
      }).then(({ sid }) => {
        signedIn.sid = sid
        return snapshot
      })
    })(payload.db.findOne)

    await refreshOperation({
      collection: { config: collectionConfig } as never,
      req: request(payload, 'a'),
    })

    expect(signedIn.sid).toBeDefined()
    expect(sessions().map((s) => s.id)).toEqual(['a', signedIn.sid])
  })

  it('two refreshes of the same session both keep it', async () => {
    const { payload, seed, sessions } = ledger()
    const now = Date.now()
    seed('a', new Date(now - HOUR), new Date(now + HOUR))
    seed('b', new Date(now - HOUR), new Date(now + HOUR))

    await Promise.all([
      refreshOperation({ collection: { config: config() } as never, req: request(payload, 'a') }),
      refreshOperation({ collection: { config: config() } as never, req: request(payload, 'a') }),
    ])

    expect(sessions().map((s) => s.id)).toEqual(['a', 'b'])
    const extended = sessions().find((s) => s.id === 'a')
    expect(Date.parse(String(extended?.expiresAt))).toBeGreaterThan(now + 7 * HOUR)
  })
})
