import { MCP_FRONT_DOOR_HEADER, MCP_KEY_LABEL_PREFIX, sealSessionApproval } from '@portfolio/shared'
import { newGrantKeypair, sealConsentGrant } from '@portfolio/shared/consent-signing'
import { type PayloadRequest, ValidationError } from 'payload'
import { grant } from '../../src/auth/mcpGrant'
import { mint } from '../../src/auth/mintKey'
import { capDocuments } from '../../src/hooks/quota'
import { HELD_PASSWORD, STORED_PASSWORD } from './password'
import { type CountCall, createFakePayload, type OwnedRow, type WriteCall } from './payload'

const FRONT_DOOR = 'a-front-door-secret-value'

const WEB_KEYS = await newGrantKeypair()

const IMPOSTOR_KEYS = await newGrantKeypair()

const GRANT_PUBLIC_KEY = WEB_KEYS.publicKey

const GRANT_SIGNING_KEY = WEB_KEYS.signingKey

const IMPOSTOR_SIGNING_KEY = IMPOSTOR_KEYS.signingKey

const OTHER_SECRET = 'a-different-secret-of-the-very-same-length!'

const BOB = 2

const BOB_EMAIL = 'bob@qa.portofoliu.app'

const BOB_JOINED = '2026-12-01T09:00:00.000Z'

const AGENT = 3

const SUSPENDED = 4

const ACCOUNT_OWNER = 1

const FORBIDDEN = 403

const BAD_REQUEST = 400

const CONFLICT = 409

const CREATED = 201

const A_SECOND = 1000

const NEW_ROW = 500

const STAMP = '2026-08-07T10:00:00.000Z'

const TXN = 'txn-abc'

const CLAUDE = `${MCP_KEY_LABEL_PREFIX}Claude via MCP`

const CLIENT = 'client-1'

const PAYLOAD_SECRET = 'the-secret-payload-derives-its-keys-from'

const BOB_SESSION = 'sid-bob'

const A_DAY = 86_400_000

const liveSession = (id: string) => ({
  id,
  createdAt: new Date(Date.now() - A_SECOND).toISOString(),
  expiresAt: new Date(Date.now() + A_DAY).toISOString(),
})

const TWIN_CLIENT = 'client-2'

const personRow = (id: number, role: string, status: string): OwnedRow => ({
  collection: 'users',
  email: id === BOB ? BOB_EMAIL : `person-${id}@qa.portofoliu.app`,
  id,
  owner: id,
  role,
  sessions: [liveSession(`sid-${id}`), ...(id === BOB ? [liveSession(BOB_SESSION)] : [])],
  status,
})

const PEOPLE: readonly OwnedRow[] = [
  personRow(BOB, 'member', 'active'),
  personRow(AGENT, 'agent', 'active'),
  personRow(SUSPENDED, 'member', 'suspended'),
  personRow(ACCOUNT_OWNER, 'owner', 'active'),
]

const heldKeys = (count: number, owner = BOB, label?: string): OwnedRow[] =>
  Array.from({ length: count }, (_, index) => ({
    collection: 'api-keys',
    id: 100 + index,
    owner,
    ...(label === undefined ? {} : { label }),
  }))

interface Held {
  readonly id: number
  readonly owner?: number
  readonly client?: string
  readonly txn?: string
  readonly label?: string
  readonly createdAt?: string
}

const connectionKey = ({
  client,
  createdAt = new Date().toISOString(),
  id,
  label = CLAUDE,
  owner = BOB,
  txn,
}: Held): OwnedRow => ({
  collection: 'api-keys',
  createdAt,
  ...(client === undefined ? {} : { grantClient: client }),
  ...(txn === undefined ? {} : { grantTxn: txn }),
  id,
  label,
  owner,
})

const duplicateGrantTxn = (): unknown =>
  new ValidationError({
    collection: 'api-keys',
    errors: [{ message: 'Value must be unique', path: 'grantTxn' }],
  })

const rawUniqueViolation = (): unknown =>
  new Error('D1_ERROR: the insert failed', {
    cause: new Error(
      'UNIQUE constraint failed: api_keys.grant_txn: SQLITE_CONSTRAINT (extended: ' +
        'SQLITE_CONSTRAINT_UNIQUE)',
    ),
  })

const keyPrefixClash = (): unknown =>
  new ValidationError({
    collection: 'api-keys',
    errors: [{ message: 'Value must be unique', path: 'keyPrefix' }],
  })

interface Attempt {
  readonly body?: Record<string, unknown>
  readonly frontDoor?: string
  readonly headers?: Record<string, string>
  readonly rows?: readonly OwnedRow[]
  readonly refuses?: unknown
  readonly refusesOnce?: unknown
}

interface Sent {
  readonly mailed: readonly string[]
  readonly creates: readonly WriteCall[]
  readonly deletes: readonly CountCall[]
  readonly surviving: () => readonly OwnedRow[]
  readonly run: () => Promise<Response>
}

const staged = (
  {
    body = {},
    frontDoor = FRONT_DOOR,
    rows = [],
    refuses,
    refusesOnce,
    headers: extra = {},
  }: Attempt,
  signedIn: boolean,
): {
  readonly fake: ReturnType<typeof createFakePayload>
  readonly mailed: string[]
  readonly req: PayloadRequest
} => {
  const fake = createFakePayload([...PEOPLE, ...rows], null)
  const mailed: string[] = []
  const text = JSON.stringify(body)
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (frontDoor !== '') {
    headers.set(MCP_FRONT_DOOR_HEADER, frontDoor)
  }
  for (const [name, value] of Object.entries(extra)) {
    headers.set(name, value)
  }
  const payload = { ...fake.req.payload, secret: PAYLOAD_SECRET } as Record<string, unknown>
  payload['db'] = {
    ...(fake.req.payload.db as object),
    findOne: () => Promise.resolve({ id: BOB, ...STORED_PASSWORD }),
  }
  payload['sendEmail'] = (message: { subject: string }) => {
    mailed.push(message.subject)
    return Promise.resolve()
  }
  const req = {
    ...fake.req,
    body: text,
    headers,
    method: 'POST',
    payload,
    text: () => Promise.resolve(text),
    user: signedIn
      ? {
          collection: 'users',
          createdAt: BOB_JOINED,
          email: BOB_EMAIL,
          id: BOB,
          role: 'member',
          status: 'active',
        }
      : null,
  } as unknown as PayloadRequest
  const minted = fake.req.payload.create as (args: unknown) => Promise<Record<string, unknown>>
  let pending = refusesOnce
  payload['create'] = async (args: { data: unknown }) => {
    await capDocuments('api-keys')({
      collection: undefined,
      data: args.data,
      operation: 'create',
      req,
    } as never)
    if (pending !== undefined) {
      const thrown = pending
      pending = undefined
      throw thrown
    }
    if (refuses !== undefined) {
      throw refuses
    }
    return { ...(await minted(args)), createdAt: STAMP, id: NEW_ROW }
  }
  return { fake, mailed, req }
}

const sentFrom = (
  {
    fake,
    mailed,
  }: { readonly fake: ReturnType<typeof createFakePayload>; readonly mailed: string[] },
  run: () => Promise<Response>,
): Sent => ({
  mailed,
  creates: fake.creates,
  deletes: fake.deletes,
  run,
  surviving: fake.surviving,
})

const attempt = (asked: Attempt): Sent => {
  const sent = staged(asked, false)
  return sentFrom(sent, () => grant.handler(sent.req) as Promise<Response>)
}

const selfMint = (asked: Attempt): Sent => {
  const sent = staged({ ...asked, body: { currentPassword: HELD_PASSWORD, ...asked.body } }, true)
  return sentFrom(sent, () => mint.handler(sent.req) as Promise<Response>)
}

const approvalFor = (userId: number, txn = TXN, sid = `sid-${userId}`, at = new Date()) =>
  sealSessionApproval({ sid, txn, userId }, PAYLOAD_SECRET, at)

const sealedFor = async (
  userId: number,
  scope: 'read' | 'read-write' = 'read',
  secondsAgo = 0,
  txn = TXN,
  clientId = CLIENT,
  approval?: string,
): Promise<string> => {
  const at = new Date(Date.now() - secondsAgo * A_SECOND)
  return sealConsentGrant(
    {
      approval: approval ?? (await approvalFor(userId, txn, `sid-${userId}`, at)),
      clientId,
      scope,
      txn,
      userId,
    },
    GRANT_SIGNING_KEY,
    at,
  )
}

const errorOf = async (response: Response): Promise<string> => {
  const body = (await response.json()) as { errors?: { message?: string }[] }
  return body.errors?.[0]?.message ?? ''
}

export {
  AGENT,
  approvalFor,
  attempt,
  BAD_REQUEST,
  BOB,
  BOB_EMAIL,
  BOB_JOINED,
  CLAUDE,
  CLIENT,
  CONFLICT,
  CREATED,
  connectionKey,
  duplicateGrantTxn,
  errorOf,
  FORBIDDEN,
  FRONT_DOOR,
  GRANT_PUBLIC_KEY,
  GRANT_SIGNING_KEY,
  heldKeys,
  IMPOSTOR_SIGNING_KEY,
  keyPrefixClash,
  OTHER_SECRET,
  PAYLOAD_SECRET,
  rawUniqueViolation,
  SUSPENDED,
  sealedFor,
  selfMint,
  TWIN_CLIENT,
  TXN,
}
