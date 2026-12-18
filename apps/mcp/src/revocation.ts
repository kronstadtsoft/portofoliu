import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider'
import { retireKey } from './cms'
import { keyIdOf } from './grant'
import { log } from './log'
import { requireSecret } from './secrets'

const TOKEN_PATH = '/token'

const TOKEN_PARTS = 3

const GRANT_LIMIT = 100

interface Carried {
  readonly userId: string
  readonly grantId: string
}

interface GrantRecord {
  readonly clientId: string
  readonly keyId: number
}

// The provider's tokens are `{userId}:{grantId}:{secret}`, which is what its own revocation reads.
const carriedBy = (token: string): Carried | null => {
  const parts = token.split(':')
  const [userId, grantId] = parts

  return parts.length === TOKEN_PARTS && userId && grantId ? { userId, grantId } : null
}

// The provider answers 200 to a token it did not revoke (RFC 7009), so whether the grant is gone
// afterwards is what shows the token was this grant's own.
const grantRecord = async (api: OAuthHelpers, carried: Carried): Promise<GrantRecord | null> => {
  const { items } = await api.listUserGrants(carried.userId, { limit: GRANT_LIMIT })
  const grant = items.find((listed) => listed.id === carried.grantId)
  const keyId = grant === undefined ? null : keyIdOf(grant)

  return grant === undefined || keyId === null ? null : { clientId: grant.clientId, keyId }
}

const revokedToken = async (request: Request): Promise<Carried | null> => {
  const { pathname } = new URL(request.url)

  if (request.method !== 'POST' || pathname !== TOKEN_PATH) {
    return null
  }

  const form = await request
    .clone()
    .formData()
    .catch(() => null)

  if (form === null || form.has('grant_type')) {
    return null
  }

  const token = form.get('token')

  return typeof token === 'string' ? carriedBy(token) : null
}

// A client that ends its own connection (RFC 7009) also ends the key only that connection held,
// so Settings stops listing an assistant that can no longer reach the ledger.
const retiringRevokedKey = async (
  request: Request,
  env: Env,
  api: OAuthHelpers,
  revoke: (request: Request) => Promise<Response>,
): Promise<Response> => {
  const carried = await revokedToken(request)
  const before = carried === null ? null : await grantRecord(api, carried)
  const response = await revoke(request)

  if (carried === null || before === null || (await grantRecord(api, carried)) !== null) {
    return response
  }

  try {
    await retireKey(env.CMS, requireSecret(env.MCP_FRONT_DOOR_SECRET, 'MCP_FRONT_DOOR_SECRET'), {
      clientId: before.clientId,
      keyId: before.keyId,
      userId: Number(carried.userId),
    })
  } catch (error) {
    log('warn', 'could not retire the key of a revoked connection', {
      keyId: before.keyId,
      err: error instanceof Error ? error.message : String(error),
    })
  }

  return response
}

export { carriedBy, retiringRevokedKey }
