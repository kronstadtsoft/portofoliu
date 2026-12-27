import { DatabaseSync } from 'node:sqlite'
import type { CollectionConfig, PayloadRequest, SanitizedCollectionConfig, Where } from 'payload'
import type { SqlClient } from '../../src/auth/sessionStore'
import { Users } from '../../src/collections/Users'
import { matches } from './payload'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const ID = 7
const SECRET = 'a-test-secret-that-signs-nothing-real'
const OLD = { hash: 'old-hash', salt: 'old-salt' }
const NEW = { hash: 'new-hash', salt: 'new-salt' }

interface Statement {
  readonly query: string
  readonly values: unknown[]
  bind: (...values: unknown[]) => Statement
}

const statement = (query: string, values: unknown[] = []): Statement => ({
  query,
  values,
  bind: (...bound) => statement(query, bound),
})

const d1Like = (db: DatabaseSync): SqlClient => ({
  prepare: (query) => statement(query),
  batch: (statements) => {
    db.exec('BEGIN')
    try {
      const results = (statements as unknown as Statement[]).map(({ query, values }) => {
        const prepared = db.prepare(query)
        const bound = values as (string | number | null)[]
        if (/^SELECT|RETURNING/.test(query)) {
          const rows = prepared.all(...bound)
          return { meta: { changes: rows.length }, results: rows }
        }
        return { meta: { changes: Number(prepared.run(...bound).changes) }, results: [] }
      })
      db.exec('COMMIT')
      return Promise.resolve(results)
    } catch (error) {
      db.exec('ROLLBACK')
      return Promise.reject(error)
    }
  },
})

// The table as the migration makes it, without the columns no statement names.
const TWO_STEP_TABLE = `CREATE TABLE two_step (
  id integer PRIMARY KEY NOT NULL, owner_id integer NOT NULL UNIQUE, confirmed_at text,
  secret text NOT NULL, recovery_codes text, last_step numeric DEFAULT 0 NOT NULL,
  recovered_session text,
  attempts numeric DEFAULT 0 NOT NULL, window_started_at text)`

interface SessionRow {
  readonly id: string
  readonly createdAt: string
  readonly expiresAt: string
}

// A users row the way the D1 adapter treats it: scalar columns on the row, sessions in their own
// table, and an updateOne that rewrites every column it is handed and replaces the whole session
// list whenever `sessions` is in the data.
const ledger = () => {
  const db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE users_sessions (
    _order integer NOT NULL, _parent_id integer NOT NULL, id text PRIMARY KEY NOT NULL,
    created_at text, expires_at text NOT NULL)`)
  db.exec('CREATE TABLE users (id integer PRIMARY KEY, hash text, status text)')
  db.exec(TWO_STEP_TABLE)
  const row: Record<string, unknown> = {
    id: ID,
    email: 'bob@qa.portofoliu.app',
    status: 'active',
    suspendedAt: null,
    resetPasswordToken: null,
    ...OLD,
  }
  const sessions = (): SessionRow[] =>
    (
      db
        .prepare(
          'SELECT id, created_at, expires_at FROM users_sessions WHERE _parent_id = ? ORDER BY _order',
        )
        .all(ID) as { id: string; created_at: string; expires_at: string }[]
    ).map((s) => ({ id: s.id, createdAt: s.created_at, expiresAt: s.expires_at }))
  const seed = (id: string, createdAt: Date, expiresAt: Date) =>
    db
      .prepare(
        'INSERT INTO users_sessions (_order, _parent_id, id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(sessions().length + 1, ID, id, createdAt.toISOString(), expiresAt.toISOString())
  let pendingChange: (() => void) | null = null
  let batches = 0
  let failingBatches: readonly number[] = []
  const landChange = () => {
    const change = pendingChange
    pendingChange = null
    change?.()
  }
  // The session statements read the users table, so it is brought up to date before each batch.
  const syncUser = () =>
    db
      .prepare('INSERT OR REPLACE INTO users (id, hash, status) VALUES (?, ?, ?)')
      .run(ID, row['hash'] as string | null, row['status'] as string)
  const client = d1Like(db)
  const payload = {
    secret: SECRET,
    config: { routes: { graphQL: '/graphql' } },
    collections: {} as Record<string, unknown>,
    logger: { error: () => undefined },
    db: {
      client: {
        prepare: client.prepare,
        batch: (statements: Parameters<SqlClient['batch']>[0]) => {
          landChange()
          syncUser()
          batches += 1
          if (failingBatches.includes(batches)) {
            return Promise.reject(new Error('D1 is unavailable'))
          }
          return client.batch(statements)
        },
      },
      findOne: () => {
        const snapshot = { ...row, sessions: sessions() }
        landChange()
        return Promise.resolve(snapshot)
      },
      // As the adapter does: with no id, the write is conditional on `where`.
      updateOne: ({
        data,
        id,
        where,
      }: {
        data: Record<string, unknown>
        id?: unknown
        where?: Where
      }) => {
        if (id === undefined && where !== undefined && !matches(row, where)) {
          return Promise.resolve(null)
        }
        const { sessions: list, ...columns } = data
        Object.assign(row, columns)
        if (Array.isArray(list)) {
          db.prepare('DELETE FROM users_sessions WHERE _parent_id = ?').run(ID)
          for (const s of list as { id: string; createdAt: unknown; expiresAt: unknown }[]) {
            seed(s.id, new Date(String(s.createdAt)), new Date(String(s.expiresAt)))
          }
        }
        return Promise.resolve({ ...row, sessions: sessions() })
      },
    },
  }
  return {
    payload,
    row,
    sessions,
    seed,
    // The password change lands right after the operation under test first touches the database.
    changePasswordMidway: () => {
      pendingChange = () => Object.assign(row, NEW)
    },
    suspendMidway: () => {
      pendingChange = () => Object.assign(row, { status: 'suspended', suspendedAt: 'now' })
    },
    landMidway: (change: () => void) => {
      pendingChange = change
    },
    changeMidway: (columns: Record<string, unknown>) => {
      pendingChange = () => Object.assign(row, columns)
    },
    issueResetLinkMidway: () => {
      pendingChange = () => Object.assign(row, { resetPasswordToken: 'a-new-link' })
    },
    failSessionWrites: () => {
      pendingChange = () => {
        db.exec('DROP TABLE users_sessions')
      }
    },
    failSecondSessionWrite: () => {
      failingBatches = [2]
    },
    failSessionWritesNumbered: (...numbers: number[]) => {
      failingBatches = numbers
    },
    endSessionsMidway: () => {
      pendingChange = () => db.prepare('DELETE FROM users_sessions').run()
    },
  }
}

const config = (): SanitizedCollectionConfig =>
  ({
    ...(Users as CollectionConfig),
    auth: { useSessions: true, tokenExpiration: 8 * 60 * 60 },
    fields: [],
    flattenedFields: [],
    hooks: { refresh: [] },
  }) as unknown as SanitizedCollectionConfig

const request = (payload: unknown, sid: string): PayloadRequest =>
  ({
    context: {},
    payload,
    t: (key: string) => key,
    url: 'https://cms.portofoliu.app/api/users/refresh-token',
    user: { id: ID, collection: 'users', _sid: sid, _strategy: 'local-jwt' },
  }) as unknown as PayloadRequest

export { config, DAY, HOUR, ID, ledger, NEW, request, SECRET }
