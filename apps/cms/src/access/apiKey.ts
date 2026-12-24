import { type ApiKeyScope, isApiKeyScope } from '@portfolio/shared'
import type { Access, FieldAccess } from 'payload'

const PERSONAL_KEY_STRATEGY = 'personal-api-key'

interface Stamped {
  readonly _apiKey?: unknown
  readonly _strategy?: unknown
}

const stampedUser = (user: unknown): Stamped => (user ?? {}) as Stamped

const keyScopeOf = (user: unknown): ApiKeyScope | null => {
  const stamp = stampedUser(user)._apiKey as { id?: unknown; scope?: unknown } | null | undefined
  return typeof stamp?.id === 'number' && isApiKeyScope(stamp.scope) ? stamp.scope : null
}

const authedByKey = (user: unknown): boolean => {
  const stamped = stampedUser(user)
  return (
    stamped._strategy === PERSONAL_KEY_STRATEGY ||
    (stamped._apiKey !== undefined && stamped._apiKey !== null)
  )
}

/** Whether the caller is a key that may only read. */
const readsOnly = (user: unknown): boolean => authedByKey(user) && keyScopeOf(user) !== 'read-write'

const sessionOnly =
  (access: Access): Access =>
  (args) =>
    authedByKey(args.req.user) ? false : access(args)

const sessionOnlyField =
  (access: FieldAccess): FieldAccess =>
  (args) =>
    authedByKey(args.req.user) ? false : access(args)

const writable =
  (access: Access): Access =>
  (args) =>
    readsOnly(args.req.user) ? false : access(args)

export { authedByKey, PERSONAL_KEY_STRATEGY, readsOnly, sessionOnly, sessionOnlyField, writable }
