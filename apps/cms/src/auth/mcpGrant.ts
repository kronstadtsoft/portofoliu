import {
  connectionExpiryCutoff,
  isExpiredConnection,
  MAX_API_KEY_LABEL,
  MCP_KEY_LABEL_PREFIX,
  openConsentGrant,
  openSessionApproval,
  PASSWORD_FREE_CONSENT_SECONDS,
  sealSessionApproval,
} from '@portfolio/shared'
import {
  addDataAndFileToRequest,
  type CollectionAfterDeleteHook,
  type Endpoint,
  type PayloadRequest,
  type Where,
} from 'payload'
import { machineReach } from '../access/surface'
import { mcpGrantErasure, mcpGrantPublicKey } from '../env'
import { countOwnRows, findOwnRows } from '../fields/owner'
import { QUOTA_RETIRING_ROWS } from '../hooks/quota'
import type { ApiKey, User } from '../payload-types'
import { answer, signedInRefusal } from './changePassword'
import { currentPasswordOf, unprovenRefusal } from './currentPassword'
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
  NOT_SIGNED_IN,
  refusal,
  SPENT_GRANT,
  UNAUTHORIZED,
} from './mintKey'
import { activeHolder } from './personalApiKey'

const CONSENT_REFUSAL =
  'That approval could not be verified, or it has expired. Start the connection again.'

const SIGN_IN_ENDED =
  'The sign-in that approved this connection has ended, for example because the password was ' +
  'changed. Nothing was connected. Start the connection again from your assistant.'

const NO_TRANSACTION = 'Name the connection request this approval is for.'

const NO_CONNECTION = 'Name the member, the key and the client of the connection to retire.'

const MAX_TRANSACTION_LENGTH = 64

const MAX_CLIENT_LENGTH = 2048

const MS_PER_SECOND = 1000

const OK = 200

const NO_CONTENT = 204

type Session = NonNullable<User['sessions']>[number]

const signedInSession = (holder: User, sid: unknown, now: Date): Session | null =>
  holder.sessions?.find(
    (session) => session.id === sid && new Date(session.expiresAt).getTime() > now.getTime(),
  ) ?? null

// A sign-in older than this approves only with the current password, or with a new sign-in for a
// member who has none, so a browser left signed in
// is not enough to hand an assistant the ledger.
const asksForPassword = (session: Session, now: Date): boolean =>
  now.getTime() - new Date(session.createdAt ?? 0).getTime() >
  PASSWORD_FREE_CONSENT_SECONDS * MS_PER_SECOND

interface Approver {
  readonly holder: User
  readonly session: Session
  readonly now: Date
}

// Payload's JWT strategy stamps the session id of the request's own sign-in onto the user.
const approverOf = (req: PayloadRequest): Approver | Response => {
  const refused = signedInRefusal(req)
  if (refused !== null) {
    return refused
  }
  const now = new Date()
  const holder = req.user as User & { _sid?: unknown }
  const session = signedInSession(holder, holder._sid, now)
  return session === null ? refusal(NOT_SIGNED_IN, UNAUTHORIZED) : { holder, session, now }
}

const transactionOf = (data: unknown): string | null => {
  const txn = (data as { txn?: unknown } | undefined)?.txn
  return typeof txn === 'string' && txn !== '' && txn.length <= MAX_TRANSACTION_LENGTH ? txn : null
}

const rowId = (row: Record<string, unknown>): number | string | null => {
  const id = row['id']
  return typeof id === 'number' || typeof id === 'string' ? id : null
}

interface EarlierKey {
  readonly id: number | string
  readonly createdAt: string | null
}

const earlierConnection = async (
  req: PayloadRequest,
  owner: number,
  grantClient: string,
): Promise<readonly EarlierKey[]> => {
  const held = await findOwnRows(
    req,
    'api-keys',
    { and: [{ owner: { equals: owner } }, { grantClient: { equals: grantClient } }] },
    { createdAt: true, grantClient: true },
  )
  return held.flatMap((row) => {
    const id = rowId(row)
    return id === null
      ? []
      : [{ id, createdAt: typeof row['createdAt'] === 'string' ? row['createdAt'] : null }]
  })
}

const liveEarlier = (earlier: readonly EarlierKey[], now: Date): readonly EarlierKey[] =>
  earlier.filter(
    (row) => !isExpiredConnection({ grantTxn: 'connection', createdAt: row.createdAt }, now),
  )

const clientOf = (req: PayloadRequest): string | null => {
  const client = req.searchParams.get('client')
  return client !== null && client !== '' && client.length <= MAX_CLIENT_LENGTH ? client : null
}

const approvalNeeds: Endpoint = {
  path: '/approval',
  method: 'get',
  handler: async (req) => {
    const approver = approverOf(req)
    if (approver instanceof Response) {
      return approver
    }
    const client = clientOf(req)
    const earlier = client === null ? [] : await earlierConnection(req, approver.holder.id, client)
    const replacesConnection = liveEarlier(earlier, approver.now).length > 0
    return answer(
      { passwordRequired: asksForPassword(approver.session, approver.now), replacesConnection },
      OK,
    )
  },
}

// The web app asks here before it signs a grant. What it gets back is bound to this member, this
// sign-in and this one request, and only this worker can make one, so the grant endpoint can tell
// that the checks below ran rather than trusting the web app's word for it.
const approve: Endpoint = {
  path: '/approval',
  method: 'post',
  handler: async (req) => {
    const approver = approverOf(req)
    if (approver instanceof Response) {
      return approver
    }
    const { holder, session, now } = approver
    await addDataAndFileToRequest(req)
    const txn = transactionOf(req.data)
    if (txn === null) {
      return refusal(NO_TRANSACTION, BAD_REQUEST)
    }
    if (asksForPassword(session, now)) {
      const unproven = await unprovenRefusal(req, holder, {
        password: currentPasswordOf(req.data),
        before: 'approving this connection',
      })
      if (unproven !== null) {
        return unproven
      }
    }
    const approval = await sealSessionApproval(
      { sid: session.id, txn, userId: holder.id },
      req.payload.secret,
      now,
    )
    return answer({ approval }, OK)
  },
}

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
  retiringLiveCount: number,
  spec: Parameters<typeof mintOneKey>[1],
): Promise<Awaited<ReturnType<typeof mintOneKey>>> => {
  req.context[QUOTA_RETIRING_ROWS] = retiringLiveCount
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
    const now = new Date()
    const consented = await openConsentGrant(sealed, mcpGrantPublicKey(), now)
    const approved =
      consented === null
        ? null
        : await openSessionApproval(consented.approval, req.payload.secret, now)
    if (
      consented === null ||
      approved === null ||
      approved.userId !== consented.userId ||
      approved.txn !== consented.txn
    ) {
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
    if (signedInSession(holder, approved.sid, now) === null) {
      return refusal(SIGN_IN_ENDED, FORBIDDEN)
    }
    req.user = actingAs(holder)
    try {
      if (await alreadySpent(req, holder.id, consented.txn)) {
        return refusal(SPENT_GRANT, CONFLICT)
      }
      const earlier = await earlierConnection(req, holder.id, consented.clientId)
      const minted = await mintReplacing(req, liveEarlier(earlier, now).length, {
        grantClient: consented.clientId,
        grantTxn: consented.txn,
        label,
        owner: holder.id,
        scope: consented.scope,
      })
      await retireEarlierConnection(
        req,
        earlier.map((row) => row.id),
        minted.doc.id,
      )
      return mintedAnswer(minted)
    } catch (error) {
      return mintRefusal(req, error)
    }
  },
}

interface Retirement {
  readonly clientId?: unknown
  readonly keyId?: unknown
  readonly userId?: unknown
}

// The assistant ended its own connection, so the key that only that connection held goes too.
// Only a connection key of that client and member is ever removed here.
const retire: Endpoint = {
  path: '/retire',
  method: 'post',
  handler: async (req) => {
    if (!(await carriesMcpFrontDoorSecret(req.headers))) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }
    await addDataAndFileToRequest(req)
    const asked = (req.data ?? {}) as Retirement
    const { clientId, keyId, userId } = asked
    if (
      typeof clientId !== 'string' ||
      clientId === '' ||
      typeof keyId !== 'number' ||
      typeof userId !== 'number'
    ) {
      return refusal(NO_CONNECTION, BAD_REQUEST)
    }
    await req.payload.db.deleteMany({
      collection: 'api-keys',
      req,
      where: {
        and: [
          { id: { equals: keyId } },
          { owner: { equals: userId } },
          { grantClient: { equals: clientId } },
        ],
      },
    })
    return new Response(null, { status: NO_CONTENT })
  },
}

const ownerIdOf = (owner: ApiKey['owner']): number | null =>
  typeof owner === 'number' ? owner : (owner?.id ?? null)

// Removing a connection's key in Settings ends the OAuth grant that carried it, so the assistant
// is answered 401 and asks to connect again rather than failing call after call.
const endConnectionOfKey: CollectionAfterDeleteHook<ApiKey> = async ({ doc, req }) => {
  const owner = ownerIdOf(doc.owner)
  if (doc.grantClient === null || doc.grantClient === undefined || owner === null) {
    return doc
  }
  const reach = mcpGrantErasure()
  if (typeof reach === 'string') {
    if (reach !== 'off-worker') {
      req.payload.logger.warn({ msg: 'could not end the connection of a removed key', reach })
    }
    return doc
  }
  try {
    await reach.revokeKeyGrants(String(owner), doc.id)
  } catch (error) {
    req.payload.logger.warn({
      msg: 'could not end the connection of a removed key',
      err: error instanceof Error ? error.message : String(error),
    })
  }
  return doc
}

const expiredConnectionsWhere = (before: string): Where => ({
  and: [{ grantTxn: { exists: true } }, { createdAt: { less_than_equal: before } }],
})

// Called daily by portfolio-prices. An assistant connection's OAuth grant expires 90 days after
// approval; this removes the expired connection keys from D1 while leaving personal API keys alone.
const pruneConnections: Endpoint = {
  path: '/prune',
  method: 'post',
  handler: async (req) => {
    if (!machineReach(req.user)) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }

    const before = connectionExpiryCutoff(new Date())
    const where = expiredConnectionsWhere(before)
    const { totalDocs } = await req.payload.count({
      collection: 'api-keys',
      overrideAccess: true,
      req,
      where,
    })

    if (totalDocs > 0) {
      await req.payload.db.deleteMany({ collection: 'api-keys', req, where })
    }

    return Response.json({ before, deleted: totalDocs })
  },
}

export {
  approvalNeeds,
  approve,
  CONSENT_REFUSAL,
  connectionLabel,
  endConnectionOfKey,
  grant,
  pruneConnections,
  retire,
  SIGN_IN_ENDED,
}
