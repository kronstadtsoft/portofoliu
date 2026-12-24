import {
  type ApiKeyScope,
  apiKeyPrefixOf,
  isApiKeyScope,
  MAX_API_KEY_LABEL,
  mintApiKeyToken,
  sha256Hex,
} from '@portfolio/shared'
import {
  APIError,
  addDataAndFileToRequest,
  type Endpoint,
  type PayloadRequest,
  ValidationError,
} from 'payload'
import { authedByKey } from '../access/apiKey'
import { isTenantWriter } from '../access/tenant'
import { sendNotice } from '../email/send'
import { accessCreatedEmail } from '../email/templates'
import type { ApiKey } from '../payload-types'
import { currentPasswordOf, unprovenRefusal } from './currentPassword'

const BAD_REQUEST = 400

const CONFLICT = 409

const CREATED = 201

const FORBIDDEN = 403

const UNAUTHORIZED = 401

const NOT_SIGNED_IN = 'You must be logged in to make this request.'

const NOT_ALLOWED = 'You are not allowed to perform this action.'

const LABEL_REFUSAL =
  `Give the key a name of at most ${MAX_API_KEY_LABEL} characters, so you can tell it ` +
  'apart from the others later.'

const SCOPE_REFUSAL = 'A key is either read or read-write.'

const SERVER_ERROR = 500

const UNAVAILABLE = 'That key could not be created. Try again.'

const SPENT_GRANT =
  'That approval has already been used. An approval works exactly once, and a key was minted ' +
  'the first time. Start the connection again from your MCP client.'

const GRANT_TXN_FIELD = 'grantTxn'

const GRANT_TXN_COLUMN = 'grant_txn'

const MAX_CAUSE_DEPTH = 6

const refusal = (message: string, status: number, code?: string): Response =>
  Response.json(
    { errors: [{ message, ...(code === undefined ? {} : { data: { code } }) }] },
    { status },
  )

const labelFrom = (value: unknown): string | null => {
  const label = typeof value === 'string' ? value.trim() : ''
  return label === '' || label.length > MAX_API_KEY_LABEL ? null : label
}

interface Minted {
  readonly doc: ApiKey
  readonly token: string
}

interface MintSpec {
  readonly owner: number
  readonly label: string
  readonly scope: ApiKeyScope
  readonly grantClient?: string
  readonly grantTxn?: string
}

const namesGrantTxn = (value: unknown): boolean =>
  typeof value === 'string' && (value === GRANT_TXN_FIELD || value.includes(GRANT_TXN_COLUMN))

const blamedPaths = (link: unknown): readonly unknown[] =>
  ((link as { data?: { errors?: { path?: unknown }[] } } | null)?.data?.errors ?? []).map(
    (entry) => entry.path,
  )

const blamesGrantTxn = (error: unknown): boolean => {
  let link: unknown = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && link !== null && link !== undefined; depth += 1) {
    if (String(link).includes(GRANT_TXN_COLUMN) || blamedPaths(link).some(namesGrantTxn)) {
      return true
    }
    link = (link as { cause?: unknown }).cause
  }
  return false
}

const mintRow = async (req: PayloadRequest, spec: MintSpec): Promise<Minted> => {
  const token = mintApiKeyToken()
  const doc = (await req.payload.create({
    collection: 'api-keys',
    data: {
      ...(spec.grantClient === undefined ? {} : { grantClient: spec.grantClient }),
      ...(spec.grantTxn === undefined ? {} : { grantTxn: spec.grantTxn }),
      keyHash: await sha256Hex(token),
      keyPrefix: apiKeyPrefixOf(token),
      label: spec.label,
      owner: spec.owner,
      scope: spec.scope,
    },
    depth: 0,
    overrideAccess: true,
    req,
  })) as ApiKey
  return { doc, token }
}

const mintUnlessSpent = async (req: PayloadRequest, spec: MintSpec): Promise<Minted | null> => {
  try {
    return await mintRow(req, spec)
  } catch (error) {
    if (blamesGrantTxn(error)) {
      return null
    }
    throw error
  }
}

const mintPastAClash = async (req: PayloadRequest, spec: MintSpec): Promise<Minted | null> => {
  try {
    return await mintUnlessSpent(req, spec)
  } catch (error) {
    if (error instanceof ValidationError) {
      return mintUnlessSpent(req, spec)
    }
    throw error
  }
}

// A new way into the ledger is worth telling the member about, whoever asked for it: a stolen
// session that mints a key, or approves an assistant, then shows up in their inbox.
const noticeOfAccess = (req: PayloadRequest, spec: MintSpec): void => {
  const holder = req.user
  if (holder === null || holder === undefined) {
    return
  }
  sendNotice(
    req,
    holder.email,
    accessCreatedEmail({
      user: holder,
      label: spec.label,
      writes: spec.scope === 'read-write',
      assistant: spec.grantClient !== undefined,
    }),
  )
}

const mintOneKey = async (req: PayloadRequest, spec: MintSpec): Promise<Minted> => {
  const minted = await mintPastAClash(req, spec)
  if (minted === null) {
    throw new APIError(SPENT_GRANT, CONFLICT)
  }
  noticeOfAccess(req, spec)
  return minted
}

const mintedAnswer = ({ doc, token }: Minted): Response =>
  Response.json(
    {
      doc: {
        createdAt: doc.createdAt,
        id: doc.id,
        keyPrefix: doc.keyPrefix,
        label: doc.label,
        lastUsedAt: doc.lastUsedAt ?? null,
        scope: doc.scope,
      },
      key: token,
    },
    { status: CREATED },
  )

const mintRefusal = (req: PayloadRequest, error: unknown): Response => {
  if (error instanceof APIError) {
    return refusal(error.message, error.status)
  }
  req.payload.logger.error({ msg: 'minting a key failed', err: error })
  return refusal(UNAVAILABLE, SERVER_ERROR)
}

type Member = Extract<PayloadRequest['user'], { collection: 'users' }>

/** The active member in a browser session, or the refusal for anyone else. */
const signedInMember = (req: PayloadRequest): Member | Response => {
  const holder = req.user
  if (holder === null || holder.collection !== 'users') {
    return refusal(NOT_SIGNED_IN, UNAUTHORIZED)
  }
  return authedByKey(holder) || !isTenantWriter(holder) ? refusal(NOT_ALLOWED, FORBIDDEN) : holder
}

const mint: Endpoint = {
  path: '/mint',
  method: 'post',
  handler: async (req) => {
    const holder = signedInMember(req)
    if (holder instanceof Response) {
      return holder
    }
    await addDataAndFileToRequest(req)
    const asked = req.data as { label?: unknown; scope?: unknown } | undefined
    const label = labelFrom(asked?.label)
    if (label === null) {
      return refusal(LABEL_REFUSAL, BAD_REQUEST)
    }
    if (!isApiKeyScope(asked?.scope)) {
      return refusal(SCOPE_REFUSAL, BAD_REQUEST)
    }
    const unproven = await unprovenRefusal(req, holder, {
      password: currentPasswordOf(asked),
      before: 'creating a key',
    })
    if (unproven !== null) {
      return unproven
    }
    return mintedAnswer(await mintOneKey(req, { label, owner: holder.id, scope: asked.scope }))
  },
}

export {
  BAD_REQUEST,
  CONFLICT,
  FORBIDDEN,
  LABEL_REFUSAL,
  labelFrom,
  mint,
  mintedAnswer,
  mintOneKey,
  mintRefusal,
  NOT_ALLOWED,
  NOT_SIGNED_IN,
  refusal,
  SPENT_GRANT,
  signedInMember,
  UNAUTHORIZED,
}
