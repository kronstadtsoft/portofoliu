import {
  isSocialProvider,
  SOCIAL_REAUTH_WINDOW_SECONDS,
  type SocialProvider,
} from '@portfolio/shared'
import type { Payload } from 'payload'
import type { User } from '../payload-types'

interface Statement {
  bind: (...values: unknown[]) => Statement
  first?: <T = Record<string, unknown>>() => Promise<T | null>
  all?: <T = Record<string, unknown>>() => Promise<{ results?: T[] }>
}

interface SqlClient {
  prepare: (query: string) => Statement
  batch: (
    statements: Statement[],
  ) => Promise<{ meta?: { changes?: number }; results?: unknown[] }[]>
}

const clientOf = (payload: Payload): SqlClient | null => {
  const client = (payload.db as unknown as { client?: SqlClient } | undefined)?.client
  return client !== undefined && typeof client.prepare === 'function' ? client : null
}

const FIND_BY_IDENTITY =
  'SELECT _parent_id FROM users_identities WHERE provider = ?1 AND subject = ?2 LIMIT 1'

const FIND_ROW_ID =
  'SELECT id FROM users_identities WHERE _parent_id = ?1 AND provider = ?2 AND subject = ?3 LIMIT 1'

const UPDATE_IDENTITY =
  'UPDATE users_identities SET email = COALESCE(?1, email), revocation_token = COALESCE(?2, revocation_token) WHERE id = ?3'

const INSERT_IDENTITY = `INSERT INTO users_identities (_order, _parent_id, id, provider, subject, email, revocation_token)
SELECT coalesce(max(_order), 0) + 1, ?1, ?2, ?3, ?4, ?5, ?6 FROM users_identities WHERE _parent_id = ?1`

const READ_APPLE_REVOCATION_TOKENS =
  "SELECT revocation_token FROM users_identities WHERE _parent_id = ?1 AND provider = 'apple' AND revocation_token IS NOT NULL AND revocation_token <> ''"

const READ_PROVIDERS =
  'SELECT provider, email FROM users_identities WHERE _parent_id = ?1 ORDER BY _order ASC'

const firstRow = async (
  client: SqlClient,
  sql: string,
  values: readonly unknown[],
): Promise<Record<string, unknown> | null> => {
  const stmt = client.prepare(sql).bind(...values)
  if (typeof stmt.first === 'function') {
    return (await stmt.first<Record<string, unknown>>()) ?? null
  }
  const [res] = await client.batch([stmt])
  const row = res?.results?.[0]
  return typeof row === 'object' && row !== null ? (row as Record<string, unknown>) : null
}

const allRows = async (
  client: SqlClient,
  sql: string,
  values: readonly unknown[],
): Promise<readonly Record<string, unknown>[]> => {
  const stmt = client.prepare(sql).bind(...values)
  if (typeof stmt.all === 'function') {
    const out = await stmt.all<Record<string, unknown>>()
    return Array.isArray(out?.results) ? out.results : []
  }
  const [res] = await client.batch([stmt])
  return Array.isArray(res?.results) ? (res.results as Record<string, unknown>[]) : []
}

export const findUserIdByIdentity = async (
  payload: Payload,
  provider: SocialProvider,
  subject: string,
): Promise<number | null> => {
  const client = clientOf(payload)
  if (client === null) {
    return null
  }
  const row = await firstRow(client, FIND_BY_IDENTITY, [provider, subject])
  const parentId = row?.['_parent_id']
  return typeof parentId === 'number' && Number.isFinite(parentId) ? parentId : null
}

export interface UpsertIdentityInput {
  readonly userId: number
  readonly provider: SocialProvider
  readonly subject: string
  readonly email: string | null
  readonly revocationToken: string | null
}

export const upsertIdentity = async (
  payload: Payload,
  input: UpsertIdentityInput,
): Promise<void> => {
  const client = clientOf(payload)
  if (client === null) {
    return
  }
  const existing = await firstRow(client, FIND_ROW_ID, [
    input.userId,
    input.provider,
    input.subject,
  ])
  const rowId = existing?.['id']
  if (typeof rowId === 'string' && rowId !== '') {
    await client.batch([
      client.prepare(UPDATE_IDENTITY).bind(input.email, input.revocationToken, rowId),
    ])
    return
  }
  await client.batch([
    client
      .prepare(INSERT_IDENTITY)
      .bind(
        input.userId,
        crypto.randomUUID(),
        input.provider,
        input.subject,
        input.email,
        input.revocationToken,
      ),
  ])
}

export const readAppleRevocationTokens = async (
  payload: Payload,
  userId: number,
  fallbackIdentities?:
    | readonly {
        readonly provider?: unknown
        readonly revocationToken?: unknown
      }[]
    | null,
): Promise<readonly string[]> => {
  const client = clientOf(payload)
  if (client !== null) {
    const rows = await allRows(client, READ_APPLE_REVOCATION_TOKENS, [userId])
    return rows.flatMap((row) =>
      typeof row['revocation_token'] === 'string' && row['revocation_token'] !== ''
        ? [row['revocation_token']]
        : [],
    )
  }
  if (!Array.isArray(fallbackIdentities)) {
    return []
  }
  return fallbackIdentities.flatMap((item) =>
    item.provider === 'apple' &&
    typeof item.revocationToken === 'string' &&
    item.revocationToken !== ''
      ? [item.revocationToken]
      : [],
  )
}

export interface PublicIdentity {
  readonly provider: SocialProvider
  readonly email: string | null
}

export const readUserIdentities = async (
  payload: Payload,
  userId: number,
): Promise<readonly PublicIdentity[]> => {
  const client = clientOf(payload)
  if (client === null) {
    return []
  }
  const rows = await allRows(client, READ_PROVIDERS, [userId])
  return rows.flatMap((row) =>
    isSocialProvider(row['provider'])
      ? [
          {
            provider: row['provider'],
            email: typeof row['email'] === 'string' ? row['email'] : null,
          },
        ]
      : [],
  )
}

const MS_PER_SECOND = 1000

// A passwordless social member can perform sensitive acts (set their first password or delete
// their membership) only inside a short window after signing in.
export const hasFreshSocialSession = (
  holder: User & { _sid?: unknown },
  now: Date = new Date(),
): boolean => {
  const sid = holder._sid
  if (typeof sid !== 'string' || sid === '' || !Array.isArray(holder.sessions)) {
    return false
  }
  const session = holder.sessions.find(
    (entry) => entry.id === sid && new Date(entry.expiresAt).getTime() > now.getTime(),
  )
  if (session?.createdAt === undefined || session.createdAt === null) {
    return false
  }
  const ageMs = now.getTime() - new Date(session.createdAt).getTime()
  return ageMs >= 0 && ageMs <= SOCIAL_REAUTH_WINDOW_SECONDS * MS_PER_SECOND
}
