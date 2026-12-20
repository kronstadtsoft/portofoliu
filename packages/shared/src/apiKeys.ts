import { base64url } from './secrets'
import { MS_PER_DAY } from './time'

const SECONDS_PER_DAY = 86_400

const MCP_CONNECTION_TTL_DAYS = 90

const MCP_CONNECTION_TTL_SECONDS = MCP_CONNECTION_TTL_DAYS * SECONDS_PER_DAY

const MCP_CONNECTION_TTL_MS = MCP_CONNECTION_TTL_DAYS * MS_PER_DAY

const API_KEY_MARKER = 'pat_'

const API_KEY_BYTES = 32

const API_KEY_BODY_LENGTH = 43

const API_KEY_PREFIX_LENGTH = 8

const MAX_API_KEY_LABEL = 60

const API_KEY_SCOPES = ['read', 'read-write'] as const

type ApiKeyScope = (typeof API_KEY_SCOPES)[number]

const API_KEY_SCOPE_LABELS: Record<ApiKeyScope, string> = {
  read: 'Read only',
  'read-write': 'Read and write',
}

const API_KEY_TOKEN = new RegExp(`^${API_KEY_MARKER}[A-Za-z0-9_-]{${API_KEY_BODY_LENGTH}}$`)

const AUTHORIZATION_HEADER = 'authorization'

const BEARER_SCHEME = 'bearer'

const mintApiKeyToken = (): string =>
  `${API_KEY_MARKER}${base64url(crypto.getRandomValues(new Uint8Array(API_KEY_BYTES)))}`

const apiKeyPrefixOf = (token: string): string =>
  API_KEY_MARKER + token.slice(API_KEY_MARKER.length, API_KEY_MARKER.length + API_KEY_PREFIX_LENGTH)

const isApiKeyScope = (value: unknown): value is ApiKeyScope =>
  API_KEY_SCOPES.includes(value as ApiKeyScope)

const bearerApiKey = (headers: Headers): string | null => {
  const presented = headers.get(AUTHORIZATION_HEADER)
  if (presented === null) {
    return null
  }
  const space = presented.indexOf(' ')
  if (space === -1 || presented.slice(0, space).toLowerCase() !== BEARER_SCHEME) {
    return null
  }
  const token = presented.slice(space + 1)
  return API_KEY_TOKEN.test(token) ? token : null
}

const carriesApiKey = (headers: Headers): boolean => bearerApiKey(headers) !== null

const connectionExpiryCutoff = (now: Date = new Date()): string =>
  new Date(now.getTime() - MCP_CONNECTION_TTL_MS).toISOString()

interface ConnectionRow {
  readonly grantTxn?: string | null
  readonly createdAt?: string | null
}

const isExpiredConnection = (row: ConnectionRow, now: Date = new Date()): boolean => {
  if (typeof row.grantTxn !== 'string' || row.grantTxn === '') {
    return false
  }
  if (typeof row.createdAt !== 'string' || row.createdAt === '') {
    return false
  }
  const created = Date.parse(row.createdAt)
  return !Number.isNaN(created) && now.getTime() - created >= MCP_CONNECTION_TTL_MS
}

export type { ApiKeyScope }
export {
  API_KEY_BODY_LENGTH,
  API_KEY_BYTES,
  API_KEY_MARKER,
  API_KEY_PREFIX_LENGTH,
  API_KEY_SCOPE_LABELS,
  API_KEY_SCOPES,
  apiKeyPrefixOf,
  bearerApiKey,
  carriesApiKey,
  connectionExpiryCutoff,
  isApiKeyScope,
  isExpiredConnection,
  MAX_API_KEY_LABEL,
  MCP_CONNECTION_TTL_DAYS,
  MCP_CONNECTION_TTL_MS,
  MCP_CONNECTION_TTL_SECONDS,
  mintApiKeyToken,
}
