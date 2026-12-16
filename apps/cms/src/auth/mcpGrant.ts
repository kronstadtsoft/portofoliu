import { MAX_API_KEY_LABEL, MCP_KEY_LABEL_PREFIX, openConsentGrant } from '@portfolio/shared'
import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from 'payload'
import { mcpGrantPublicKey } from '../env'
import { countOwnRows, findOwnRows } from '../fields/owner'
import { QUOTA_RETIRING_ROWS } from '../hooks/quota'
import type { User } from '../payload-types'
import { carriesMcpFrontDoorSecret } from './frontDoor'
import {
  BAD_REQUEST,
  CONFLICT,
  FORBIDDEN,
  LABEL_REFUSAL,
  labelFrom,
  mintedAnswer,
  mintOneKey,
  mintRefusal,
  NOT_ALLOWED,
  refusal,
  SPENT_GRANT,
} from './mintKey'
import { activeHolder } from './personalApiKey'

const CONSENT_REFUSAL =
  'That approval could not be verified, or it has expired. Start the connection again.'

interface GrantBody {
  readonly grant?: unknown
  readonly label?: unknown
}

const connectionLabel = (value: unknown): string | null => {
  const named = labelFrom(value)
  if (named === null) {
    return null
  }
  if (named.startsWith(MCP_KEY_LABEL_PREFIX)) {
    return named
  }
  return `${MCP_KEY_LABEL_PREFIX}${named}`.slice(0, MAX_API_KEY_LABEL)
}

const actingAs = (holder: User): PayloadRequest['user'] =>
  ({ ...holder, collection: 'users' }) as PayloadRequest['user']

const alreadySpent = async (
  req: PayloadRequest,
  owner: number,
  grantTxn: string,
): Promise<boolean> =>
  (await countOwnRows(req, 'api-keys', {
    and: [{ owner: { equals: owner } }, { grantTxn: { equals: grantTxn } }],
  })) > 0

const rowId = (row: Record<string, unknown>): number | string | null => {
  const id = row['id']
  return typeof id === 'number' || typeof id === 'string' ? id : null
}

const earlierConnection = async (
  req: PayloadRequest,
  owner: number,
  grantClient: string,
): Promise<readonly (number | string)[]> => {
  const held = await findOwnRows(
    req,
    'api-keys',
    { and: [{ owner: { equals: owner } }, { grantClient: { equals: grantClient } }] },
    { grantClient: true },
  )
  return held.flatMap((row) => {
    const id = rowId(row)
    return id === null ? [] : [id]
  })
}

// Runs only after the new key exists, so a mint that fails never costs the member the
// connection that was still working.
const retireEarlierConnection = async (
  req: PayloadRequest,
  earlier: readonly (number | string)[],
  minted: number | string,
): Promise<void> => {
  for (const id of earlier) {
    if (String(id) !== String(minted)) {
      await req.payload.delete({ collection: 'api-keys', id, overrideAccess: true, req })
    }
  }
}

const mintReplacing = async (
  req: PayloadRequest,
  earlier: readonly (number | string)[],
  spec: Parameters<typeof mintOneKey>[1],
): Promise<Awaited<ReturnType<typeof mintOneKey>>> => {
  req.context[QUOTA_RETIRING_ROWS] = earlier.length
  try {
    return await mintOneKey(req, spec)
  } finally {
    delete req.context[QUOTA_RETIRING_ROWS]
  }
}

const grant: Endpoint = {
  path: '/grant',
  method: 'post',
  handler: async (req) => {
    if (!(await carriesMcpFrontDoorSecret(req.headers))) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }
    await addDataAndFileToRequest(req)
    const asked = req.data as GrantBody | undefined
    const sealed = typeof asked?.grant === 'string' ? asked.grant : ''
    const consented = await openConsentGrant(sealed, mcpGrantPublicKey(), new Date())
    if (consented === null) {
      return refusal(CONSENT_REFUSAL, FORBIDDEN)
    }
    const label = connectionLabel(asked?.label)
    if (label === null) {
      return refusal(LABEL_REFUSAL, BAD_REQUEST)
    }
    const holder = await activeHolder(req.payload, consented.userId)
    if (holder === null) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }
    req.user = actingAs(holder)
    try {
      if (await alreadySpent(req, holder.id, consented.txn)) {
        return refusal(SPENT_GRANT, CONFLICT)
      }
      const earlier = await earlierConnection(req, holder.id, consented.clientId)
      const minted = await mintReplacing(req, earlier, {
        grantClient: consented.clientId,
        grantTxn: consented.txn,
        label,
        owner: holder.id,
        scope: consented.scope,
      })
      await retireEarlierConnection(req, earlier, minted.doc.id)
      return mintedAnswer(minted)
    } catch (error) {
      return mintRefusal(req, error)
    }
  },
}

export { CONSENT_REFUSAL, connectionLabel, grant }
