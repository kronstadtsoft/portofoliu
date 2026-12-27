import { AuthenticationError, type Payload, type PayloadRequest } from 'payload'
import { RESETTING_PASSWORD, TWO_STEP_CODE } from './passwordContext'
import { accountSuspended } from './suspended'
import { sealChallenge, tooManyCodes, twoStepRequired, wrongCode } from './twoStepChallenge'
import { noticeOfRecovery, noticeOfWrongCodes } from './twoStepNotice'
import { checkCode } from './twoStepStore'

// Payload's own session code read the whole user row and wrote all of it back, so a sign-in,
// sign-out or refresh that overlapped a password change could restore the old hash. The patched
// payload (see patches/) routes every session write through this store instead, and each method
// is one statement batch on `users_sessions` rows only: nothing else on the row is ever written,
// and no writer rewrites the whole list, so none can drop a session another one added.

const SESSION_CAP_DAYS = 30

interface StoredSession {
  readonly id: string
  readonly createdAt: Date
  readonly expiresAt: Date
}

type UserId = number | string

// The account as the sign-in read it, before the password was checked.
interface CheckedUser {
  readonly id: UserId
  readonly hash?: string | null
  readonly status?: string
  readonly email?: string
  readonly name?: string | null
}

interface SessionStore {
  readonly add: (args: {
    payload: Payload
    req?: PayloadRequest
    user: CheckedUser
    session: StoredSession
  }) => Promise<void>
  readonly extend: (args: {
    payload: Payload
    userId: UserId
    sid: string
    expiresAt: Date
  }) => Promise<boolean>
  readonly revoke: (args: {
    payload: Payload
    userId: UserId
    sid?: string
    except?: string
    createdBefore?: Date
  }) => Promise<void>
}

interface Statement {
  bind: (...values: unknown[]) => Statement
}

interface SqlClient {
  prepare: (query: string) => Statement
  batch: (
    statements: Statement[],
  ) => Promise<{ meta: { changes: number }; results?: readonly unknown[] }[]>
}

const PRUNE = 'DELETE FROM users_sessions WHERE _parent_id = ?1 AND expires_at <= ?2'

// A sign-in reads the row, checks the password, then adds its session. The insert happens only
// while the hash it checked is still stored and the account is not suspended, so a password
// change or a suspension that lands in between, and has already ended every session, is not
// followed by a session that began before it. A sign-in that overlaps an opportunistic rehash
// after an iteration change sees a changed hash and is refused once; that is accepted.
//
// Every way of signing in ends in this insert: the password, Apple, Google, a reset link and the
// admin. So the second step is a condition of it, and no sign-in can leave the step out.
const INSERT = `INSERT INTO users_sessions (_order, _parent_id, id, created_at, expires_at)
SELECT coalesce(max(_order), 0) + 1, ?1, ?2, ?3, ?4 FROM users_sessions WHERE _parent_id = ?1
HAVING EXISTS (SELECT 1 FROM users WHERE id = ?1 AND hash = ?5 AND status <> 'suspended')
AND (?6 = 1 OR NOT EXISTS (SELECT 1 FROM two_step WHERE owner_id = ?1 AND confirmed_at IS NOT NULL))`

const AWAITS_CODE = `SELECT 1 FROM users JOIN two_step ON two_step.owner_id = users.id
WHERE users.id = ?1 AND users.hash = ?2 AND users.status <> 'suspended'
AND two_step.confirmed_at IS NOT NULL`

// Lets the session a recovery code began repair the setup, since that code may have been the last.
const RECOVERED = 'UPDATE two_step SET recovered_session = ?2 WHERE owner_id = ?1'

const CAP = `strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+${SESSION_CAP_DAYS} days')`

const EXTEND = `UPDATE users_sessions SET expires_at = min(?3, ${CAP})
WHERE _parent_id = ?1 AND id = ?2 AND expires_at > ?4 AND ${CAP} > ?4`

const REVOKE_ONE = 'DELETE FROM users_sessions WHERE _parent_id = ?1 AND id = ?2'

const REVOKE_ALL = 'DELETE FROM users_sessions WHERE _parent_id = ?1'

const REVOKE_OTHERS = 'DELETE FROM users_sessions WHERE _parent_id = ?1 AND id <> ?2'

const REVOKE_OLDER = 'DELETE FROM users_sessions WHERE _parent_id = ?1 AND created_at < ?2'

// The D1 adapter keeps the binding (or its read-replica session) here.
const clientOf = (payload: Payload): SqlClient =>
  (payload.db as unknown as { client: SqlClient }).client

type Added = Parameters<SessionStore['add']>[0]

type SecondStep = 'none' | 'totp' | 'recovery'

const insertSession = async (
  { payload, user, session }: Added,
  secondStep: SecondStep,
): Promise<boolean> => {
  const client = clientOf(payload)
  const now = session.createdAt.toISOString()
  const [, added] = await client.batch([
    client.prepare(PRUNE).bind(user.id, now),
    client
      .prepare(INSERT)
      .bind(
        user.id,
        session.id,
        now,
        session.expiresAt.toISOString(),
        user.hash ?? null,
        secondStep === 'none' ? 0 : 1,
      ),
    ...(secondStep === 'recovery' ? [client.prepare(RECOVERED).bind(user.id, session.id)] : []),
  ])
  return added !== undefined && added.meta.changes > 0
}

const awaitsCode = async ({ payload, user }: Added): Promise<boolean> => {
  const client = clientOf(payload)
  const [found] = await client.batch([client.prepare(AWAITS_CODE).bind(user.id, user.hash ?? null)])
  return (found?.results?.length ?? 0) > 0
}

const requireCode = async ({ payload, req, user }: Added): Promise<SecondStep> => {
  const typed = req?.context[TWO_STEP_CODE]
  if (req === undefined || typeof typed !== 'string') {
    // A reset cannot go on to the second step: Payload answers that the password was saved, and
    // logs this error, so it carries no challenge.
    throw twoStepRequired(
      req?.context[RESETTING_PASSWORD] === true ? null : await sealChallenge(payload, user),
    )
  }
  const outcome = await checkCode(payload, Number(user.id), typed)
  if (outcome.kind === 'gone') {
    return 'none'
  }
  if (outcome.kind === 'too-many') {
    throw tooManyCodes()
  }
  if (outcome.kind === 'wrong') {
    if (outcome.last) {
      noticeOfWrongCodes(req, user, 'sign-in')
    }
    throw wrongCode()
  }
  if (outcome.used === 'recovery') {
    noticeOfRecovery(req, user, outcome.recoveryLeft)
  }
  return outcome.used
}

const usersSessionStore: SessionStore = {
  async add(args) {
    if (await insertSession(args, 'none')) {
      return
    }
    if ((await awaitsCode(args)) && (await insertSession(args, await requireCode(args)))) {
      return
    }
    throw args.user.status === 'suspended' ? accountSuspended() : new AuthenticationError()
  },
  async extend({ payload, userId, sid, expiresAt }) {
    const client = clientOf(payload)
    const now = new Date().toISOString()
    const [, extended] = await client.batch([
      client.prepare(PRUNE).bind(userId, now),
      client.prepare(EXTEND).bind(userId, sid, expiresAt.toISOString(), now),
    ])
    return extended !== undefined && extended.meta.changes > 0
  },
  async revoke({ payload, userId, sid, except, createdBefore }) {
    const client = clientOf(payload)
    if (except !== undefined) {
      await client.batch([client.prepare(REVOKE_OTHERS).bind(userId, except)])
      return
    }
    const statement =
      sid === undefined
        ? createdBefore === undefined
          ? client.prepare(REVOKE_ALL).bind(userId)
          : client.prepare(REVOKE_OLDER).bind(userId, createdBefore.toISOString())
        : client.prepare(REVOKE_ONE).bind(userId, sid)
    await client.batch([statement])
  },
}

export { SESSION_CAP_DAYS, type SessionStore, type SqlClient, usersSessionStore }
