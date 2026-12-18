import {
  API_KEY_MARKER,
  APP_SURFACE_HEADER,
  CMS_ORIGIN,
  EXPECTED_UPDATED_AT_HEADER,
  MCP_FRONT_DOOR_HEADER,
  MEMBER_SURFACE,
} from '@portfolio/shared'
import { asArray, asNumber, asRecord, asText, parseJson } from './json'
import { restatedRefusals } from './refusals'

const CMS_TIMEOUT_MS = 10_000

const TOO_MANY_REQUESTS = 429

const GRANT_PATH = '/api/api-keys/grant'

const RETIRE_PATH = '/api/api-keys/retire'

const ME_PATH = '/api/users/me'

const UNAUTHORIZED = 401

const FORBIDDEN = 403

interface RateLimitState {
  readonly retryAfterSeconds: number | null
  readonly limit: number | null
  readonly remaining: number | null
  readonly resetSeconds: number | null
}

interface GrantedKey {
  readonly key: string
  readonly keyId: number
}

interface KeyedCms {
  readonly read: (path: string) => Promise<unknown>
  readonly create: (path: string, body: unknown) => Promise<unknown>
  readonly update: (path: string, body: unknown, editedFrom?: string) => Promise<unknown>
  readonly remove: (path: string) => Promise<unknown>
  readonly keyDead: () => boolean
}

interface Retirement {
  readonly clientId: string
  readonly keyId: number
  readonly userId: number
}

class CmsError extends Error {
  readonly status: number

  readonly detail: string

  readonly rateLimit: RateLimitState

  constructor(status: number, detail: string, rateLimit: RateLimitState) {
    super(`the CMS answered ${status}: ${detail}`)
    this.name = 'CmsError'
    this.status = status
    this.detail = detail
    this.rateLimit = rateLimit
  }
}

const intHeader = (headers: Headers, name: string): number | null => {
  const raw = headers.get(name)
  const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10)

  return Number.isFinite(parsed) ? parsed : null
}

const rateLimitOf = (headers: Headers): RateLimitState => ({
  retryAfterSeconds: intHeader(headers, 'Retry-After'),
  limit: intHeader(headers, 'RateLimit-Limit'),
  remaining: intHeader(headers, 'RateLimit-Remaining'),
  resetSeconds: intHeader(headers, 'RateLimit-Reset'),
})

const textsOf = (entries: readonly unknown[]): readonly string[] =>
  entries
    .map((entry) => asText(asRecord(entry)?.['message']))
    .filter((message): message is string => message !== null)

const messagesOf = (entry: unknown): readonly string[] => {
  const record = asRecord(entry)
  const own = textsOf([record])
  const nested = textsOf(asArray(asRecord(record?.['data'])?.['errors']))

  return [...own, ...nested]
}

const messagesIn = (body: unknown): string | null => {
  const errors = asArray(asRecord(body)?.['errors']).flatMap(messagesOf)

  return errors.length === 0 ? null : errors.join(' ')
}

const detailOf = (text: string): string => {
  const body = parseJson(text)

  return (
    restatedRefusals(body) ??
    messagesIn(body) ??
    'Check the request and your connection permissions.'
  )
}

const isRateLimited = (error: unknown): error is CmsError =>
  error instanceof CmsError && error.status === TOO_MANY_REQUESTS

const send = async (cms: Fetcher, path: string, init: RequestInit): Promise<unknown> => {
  const response = await cms.fetch(`${CMS_ORIGIN}${path}`, {
    ...init,
    signal: AbortSignal.timeout(CMS_TIMEOUT_MS),
  })
  const text = await response.text()

  if (!response.ok) {
    throw new CmsError(response.status, detailOf(text), rateLimitOf(response.headers))
  }

  const parsed = parseJson(text)

  if (parsed === undefined) {
    throw new CmsError(
      response.status,
      'the response body was not JSON',
      rateLimitOf(response.headers),
    )
  }

  return parsed
}

// The CMS refuses a removed key on a collection route with the same 403 as any other refusal,
// so a 403 is followed by one question it answers apart: whether this key still names anybody.
const keyStillHeld = async (cms: Fetcher, headers: Record<string, string>): Promise<boolean> => {
  try {
    const me = await send(cms, ME_PATH, { method: 'GET', headers })

    return asRecord(asRecord(me)?.['user']) !== null
  } catch {
    return true
  }
}

const keyedCms = (cms: Fetcher, key: string): KeyedCms => {
  const headers = {
    authorization: `Bearer ${key}`,
    [APP_SURFACE_HEADER]: MEMBER_SURFACE,
    'content-type': 'application/json',
  }
  let dead = false

  const call = async (
    path: string,
    init: RequestInit,
    extra: Record<string, string> = {},
  ): Promise<unknown> => {
    try {
      return await send(cms, path, { ...init, headers: { ...headers, ...extra } })
    } catch (error) {
      if (
        error instanceof CmsError &&
        (error.status === UNAUTHORIZED ||
          (error.status === FORBIDDEN && !(await keyStillHeld(cms, headers))))
      ) {
        dead = true
        throw new CmsError(UNAUTHORIZED, error.detail, error.rateLimit)
      }

      throw error
    }
  }

  return {
    read: (path) => call(path, { method: 'GET' }),
    create: (path, body) => call(path, { method: 'POST', body: JSON.stringify(body) }),
    update: (path, body, editedFrom) =>
      call(
        path,
        { method: 'PATCH', body: JSON.stringify(body) },
        editedFrom === undefined ? {} : { [EXPECTED_UPDATED_AT_HEADER]: editedFrom },
      ),
    remove: (path) => call(path, { method: 'DELETE' }),
    keyDead: () => dead,
  }
}

const grantKey = async (
  cms: Fetcher,
  secret: string,
  grant: string,
  label: string,
): Promise<GrantedKey> => {
  const body = await send(cms, GRANT_PATH, {
    method: 'POST',
    headers: {
      [MCP_FRONT_DOOR_HEADER]: secret,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ grant, label }),
  })
  const minted = asRecord(body)
  const key = asText(minted?.['key'])
  const keyId = asNumber(asRecord(minted?.['doc'])?.['id'])

  if (key === null || !key.startsWith(API_KEY_MARKER) || keyId === null) {
    throw new Error('the CMS accepted the grant but minted no readable key')
  }

  return { key, keyId }
}

const retireKey = async (cms: Fetcher, secret: string, retirement: Retirement): Promise<void> => {
  const response = await cms.fetch(`${CMS_ORIGIN}${RETIRE_PATH}`, {
    method: 'POST',
    headers: { [MCP_FRONT_DOOR_HEADER]: secret, 'content-type': 'application/json' },
    body: JSON.stringify(retirement),
    signal: AbortSignal.timeout(CMS_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw new CmsError(
      response.status,
      detailOf(await response.text()),
      rateLimitOf(response.headers),
    )
  }
}

export type { GrantedKey, KeyedCms, RateLimitState }
export { CmsError, grantKey, isRateLimited, keyedCms, retireKey }
