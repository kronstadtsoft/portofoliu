import type { Payload } from 'payload'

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

interface SessionStore {
  readonly add: (args: {
    payload: Payload
    userId: UserId
    session: StoredSession
  }) => Promise<void>
  readonly extend: (args: {
    payload: Payload
    userId: UserId
    sid: string
    expiresAt: Date
  }) => Promise<boolean>
  readonly revoke: (args: { payload: Payload; userId: UserId; sid?: string }) => Promise<void>
}

interface Statement {
  bind: (...values: unknown[]) => Statement
}

interface SqlClient {
  prepare: (query: string) => Statement
  batch: (statements: Statement[]) => Promise<{ meta: { changes: number } }[]>
}

const PRUNE = 'DELETE FROM users_sessions WHERE _parent_id = ?1 AND expires_at <= ?2'

const INSERT = `INSERT INTO users_sessions (_order, _parent_id, id, created_at, expires_at)
SELECT coalesce(max(_order), 0) + 1, ?1, ?2, ?3, ?4 FROM users_sessions WHERE _parent_id = ?1`

const CAP = `strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+${SESSION_CAP_DAYS} days')`

const EXTEND = `UPDATE users_sessions SET expires_at = min(?3, ${CAP})
WHERE _parent_id = ?1 AND id = ?2 AND expires_at > ?4 AND ${CAP} > ?4`

const REVOKE_ONE = 'DELETE FROM users_sessions WHERE _parent_id = ?1 AND id = ?2'

const REVOKE_ALL = 'DELETE FROM users_sessions WHERE _parent_id = ?1'

// The D1 adapter keeps the binding (or its read-replica session) here.
const clientOf = (payload: Payload): SqlClient =>
  (payload.db as unknown as { client: SqlClient }).client

const usersSessionStore: SessionStore = {
  async add({ payload, userId, session }) {
    const client = clientOf(payload)
    const now = session.createdAt.toISOString()
    await client.batch([
      client.prepare(PRUNE).bind(userId, now),
      client.prepare(INSERT).bind(userId, session.id, now, session.expiresAt.toISOString()),
    ])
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
  async revoke({ payload, userId, sid }) {
    const client = clientOf(payload)
    await client.batch([
      sid === undefined
        ? client.prepare(REVOKE_ALL).bind(userId)
        : client.prepare(REVOKE_ONE).bind(userId, sid),
    ])
  },
}

export { SESSION_CAP_DAYS, type SessionStore, type SqlClient, usersSessionStore }
