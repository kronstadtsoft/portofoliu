import { retireKey } from './cms'
import { asNumber, asRecord, asText } from './json'
import { log } from './log'
import { requireSecret } from './secrets'

const TOKEN_PATH = '/token'

const TOKEN_PARTS = 3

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

const grantKey = ({ userId, grantId }: Carried): string => `grant:${userId}:${grantId}`

const storedGrant = async (env: Env, carried: Carried): Promise<GrantRecord | null> => {
  const record = asRecord(await env.OAUTH_KV.get(grantKey(carried), { type: 'json' }))
  const clientId = asText(record?.['clientId'])
  const keyId = asNumber(asRecord(record?.['metadata'])?.['keyId'])

  return clientId === null || keyId === null ? null : { clientId, keyId }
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
  revoke: (request: Request) => Promise<Response>,
): Promise<Response> => {
  const carried = await revokedToken(request)
  const before = carried === null ? null : await storedGrant(env, carried)
  const response = await revoke(request)

  if (carried === null || before === null || (await storedGrant(env, carried)) !== null) {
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
