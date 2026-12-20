import { AsyncLocalStorage } from 'node:async_hooks'
import {
  apiKeyPrefixOf,
  bearerApiKey,
  hexDigestsMatch,
  isExpiredConnection,
  sha256Hex,
} from '@portfolio/shared'
import type {
  AuthStrategy,
  AuthStrategyResult,
  CollectionMeHook,
  Payload,
  PayloadRequest,
} from 'payload'
import { authedByKey, PERSONAL_KEY_STRATEGY } from '../access/apiKey'
import { ownerIdOf } from '../fields/owner'
import type { ApiKey, User } from '../payload-types'
import { afterResponse } from './afterResponse'

const LAST_USED_FRESH_MS = 5 * 60_000

const NOBODY: AuthStrategyResult = { user: null }

const lastUsedAge = (row: ApiKey): number => {
  const written = typeof row.lastUsedAt === 'string' ? Date.parse(row.lastUsedAt) : 0
  return Date.now() - (Number.isNaN(written) ? 0 : written)
}

const touch = (payload: Payload, row: ApiKey): void => {
  if (lastUsedAge(row) < LAST_USED_FRESH_MS) {
    return
  }
  afterResponse(
    payload.db
      .updateOne({
        collection: 'api-keys',
        data: { lastUsedAt: new Date().toISOString() },
        id: row.id,
        returning: false,
      })
      .catch((error: unknown) => {
        payload.logger.error({ msg: 'lastUsedAt write failed', err: error, keyId: row.id })
      }),
  )
}

const rowFor = async (payload: Payload, token: string): Promise<ApiKey | null> => {
  const { docs } = await payload.find({
    collection: 'api-keys',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    where: { keyPrefix: { equals: apiKeyPrefixOf(token) } },
  })
  const [row] = docs
  if (row === undefined || isExpiredConnection(row, new Date())) {
    return null
  }
  return hexDigestsMatch(await sha256Hex(token), row.keyHash) ? row : null
}

const activeHolder = async (payload: Payload, id: number): Promise<User | null> => {
  const holder = (await payload.findByID({
    collection: 'users',
    depth: 0,
    disableErrors: true,
    id,
    overrideAccess: true,
  })) as User | null | undefined
  if (holder === null || holder === undefined) {
    return null
  }
  return holder.status === 'active' && holder.role !== 'agent' ? holder : null
}

const holderOf = (payload: Payload, row: ApiKey): Promise<User | null> => {
  const id = ownerIdOf(row.owner)
  return id === null ? Promise.resolve(null) : activeHolder(payload, id)
}

interface ResolvedKey {
  readonly holder: User
  readonly row: ApiKey
  readonly token: string
}

const resolvedForRequest = new AsyncLocalStorage<ResolvedKey>()

/** `unknown` when no key matches the token at all, as after the key was removed. */
const lookUpKey = async (
  payload: Payload,
  token: string,
): Promise<ResolvedKey | 'unknown' | 'unheld'> => {
  const row = await rowFor(payload, token)
  if (row === null) {
    return 'unknown'
  }
  const holder = await holderOf(payload, row)
  return holder === null ? 'unheld' : { holder, row, token }
}

const resolveKeyHolder = async (payload: Payload, token: string): Promise<ResolvedKey | null> => {
  const found = await lookUpKey(payload, token)
  return typeof found === 'string' ? null : found
}

const withResolvedKey = <T>(hit: ResolvedKey, run: () => Promise<T>): Promise<T> =>
  resolvedForRequest.run(hit, run)

const alreadyResolved = (token: string): ResolvedKey | null => {
  const hit = resolvedForRequest.getStore()
  return hit !== undefined && hit.token === token ? hit : null
}

// Both markers are required here because Payload declares `_strategy` optional, and
// `authedByKey` reads either one alone as proof of a key. A stamp missing one is a bearer
// that some access check treats as a session.
interface KeyStamp {
  readonly _apiKey: { readonly id: number; readonly scope: ApiKey['scope'] }
  readonly _strategy: typeof PERSONAL_KEY_STRATEGY
}

type StampedUser = KeyStamp & NonNullable<AuthStrategyResult['user']>

const stamped = (holder: User, row: ApiKey): AuthStrategyResult => {
  const user: StampedUser = {
    ...holder,
    _apiKey: { id: row.id, scope: row.scope },
    _strategy: PERSONAL_KEY_STRATEGY,
    collection: 'users',
  }
  return { user }
}

const personalApiKey: AuthStrategy = {
  name: PERSONAL_KEY_STRATEGY,
  authenticate: async ({ headers, payload }) => {
    const token = bearerApiKey(headers)
    if (token === null) {
      return NOBODY
    }
    const hit = alreadyResolved(token) ?? (await resolveKeyHolder(payload, token))
    if (hit === null) {
      return NOBODY
    }
    touch(payload, hit.row)
    return stamped(hit.holder, hit.row)
  },
}

interface MeAnswer {
  exp: number
  user: User
}

const answerWithoutExpiry = (user: User): MeAnswer => ({ user }) as MeAnswer

const keyHolderMe: CollectionMeHook<User> = ({
  args,
  user,
}: {
  args: { req: PayloadRequest }
  user: User
}) => (authedByKey(args.req.user) ? answerWithoutExpiry(user) : undefined)

export type { ResolvedKey }
export { activeHolder, keyHolderMe, lookUpKey, personalApiKey, resolveKeyHolder, withResolvedKey }
