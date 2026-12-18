import { WorkerEntrypoint } from 'cloudflare:workers'
import { getOAuthApi, type OAuthHelpers } from '@cloudflare/workers-oauth-provider'
import type { GrantErasureRpc } from '@portfolio/shared'
import { keyIdOf } from './grant'
import { log } from './log'
import { providerOptions } from './provider'

const GRANT_PAGE = 100

const GRANT_SWEEPS = 5

const ACCOUNT_ID = /^\d+$/

const NOT_AN_ACCOUNT =
  'revokeUserGrants takes the numeric id of one account, and was called with something else'

const notEmptied = (userId: string): string =>
  `the OAuth grants of ${userId} were still listed after ${GRANT_SWEEPS} sweeps of ${GRANT_PAGE}`

const sweep = async (
  api: OAuthHelpers,
  userId: string,
  revoked: Set<string>,
  left: number,
): Promise<number> => {
  const page = await api.listUserGrants(userId, { limit: GRANT_PAGE })

  for (const grant of page.items) {
    await api.revokeGrant(grant.id, userId)
    revoked.add(grant.id)
  }

  if (page.items.length === 0) {
    return revoked.size
  }

  if (left === 0) {
    throw new Error(notEmptied(userId))
  }

  return sweep(api, userId, revoked, left - 1)
}

const revokeEveryGrant = (api: OAuthHelpers, userId: string): Promise<number> =>
  sweep(api, userId, new Set(), GRANT_SWEEPS)

const accountOf = (userId: string): string => {
  const asked = userId.trim()

  if (!ACCOUNT_ID.test(asked)) {
    throw new Error(NOT_AN_ACCOUNT)
  }

  return asked
}

const grantsCarrying = async (
  api: OAuthHelpers,
  userId: string,
  keyId: number,
  cursor?: string,
): Promise<readonly string[]> => {
  const page = await api.listUserGrants(userId, {
    limit: GRANT_PAGE,
    ...(cursor === undefined ? {} : { cursor }),
  })
  const carrying = page.items.filter((grant) => keyIdOf(grant) === keyId).map((grant) => grant.id)

  return page.cursor === undefined
    ? carrying
    : [...carrying, ...(await grantsCarrying(api, userId, keyId, page.cursor))]
}

const revokeGrantsOfKey = async (
  api: OAuthHelpers,
  userId: string,
  keyId: number,
): Promise<number> => {
  const carrying = await grantsCarrying(api, userId, keyId)

  for (const grantId of carrying) {
    await api.revokeGrant(grantId, userId)
  }

  return carrying.length
}

class GrantErasure extends WorkerEntrypoint<Env> implements GrantErasureRpc {
  async revokeKeyGrants(userId: string, keyId: number): Promise<number> {
    const asked = accountOf(userId)
    const revoked = await revokeGrantsOfKey(getOAuthApi(providerOptions, this.env), asked, keyId)

    log('info', 'revoked the OAuth grants of a removed key', { userId: asked, keyId, revoked })

    return revoked
  }

  async revokeUserGrants(userId: string): Promise<number> {
    const asked = accountOf(userId)

    const revoked = await revokeEveryGrant(getOAuthApi(providerOptions, this.env), asked)

    log('info', 'revoked every OAuth grant held for an erased account', {
      userId: asked,
      revoked,
    })

    return revoked
  }
}

export { GRANT_PAGE, GrantErasure }
