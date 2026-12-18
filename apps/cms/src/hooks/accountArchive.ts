import type {
  CollectionAfterChangeHook,
  CollectionBeforeValidateHook,
  PayloadRequest,
} from 'payload'
import { APIError, ValidationError } from 'payload'
import { effectiveOwnerId, findOwnRows, ownerIdOf } from '../fields/owner'
import type { Holding } from '../payload-types'

type RowId = number | string

const CLOSED_HOLDINGS = 'closedHoldings'

const ATTACH_REFUSAL =
  'That account is archived, and an archived account holds no open holdings. Unarchive the ' +
  'account first, or set the holding to Held directly.'

const REOPEN_REFUSAL =
  'This holding is in an archived account. Unarchive the account first, then reopen the ' +
  'holding. Unarchiving reopens nothing by itself.'

const UNPINNABLE_ARCHIVE =
  'This account is archived, but the positions it held could not be closed: the stored ' +
  'account row names no owner, so there is no tenant to close them in. The archive is ' +
  'applied and the holdings are not, which means net worth still counts them. Give the ' +
  'account an owner and archive it again.'

const rowId = (value: unknown): RowId | null => {
  if (typeof value === 'number' || typeof value === 'string') {
    return value
  }

  const id = (value as { id?: unknown } | null | undefined)?.id

  return typeof id === 'number' || typeof id === 'string' ? id : null
}

const closeHoldingsOnArchive: CollectionAfterChangeHook = async ({
  data,
  doc,
  operation,
  previousDoc,
  req,
}) => {
  const saved = doc as Record<string, unknown>
  const before = previousDoc as Record<string, unknown> | undefined
  const asked = (data as Record<string, unknown> | undefined)?.['archived']

  if (before?.['archived'] === true || !(asked === true || saved['archived'] === true)) {
    return doc
  }

  if (operation === 'create') {
    return { ...saved, [CLOSED_HOLDINGS]: 0 }
  }

  const owner = ownerIdOf(before?.['owner'])
  const account = rowId(before?.['id'])

  if (owner === null || account === null) {
    throw new APIError(UNPINNABLE_ARCHIVE, 500)
  }

  const open = await findOwnRows(
    req,
    'holdings',
    {
      and: [
        { owner: { equals: owner } },
        { account: { equals: account } },
        { closedAt: { exists: false } },
      ],
    },
    { closedAt: true },
  )

  const closedAt = new Date().toISOString()
  let closed = 0

  for (const holding of open) {
    const id = rowId(holding['id'])

    if (id !== null) {
      await req.payload.update({
        collection: 'holdings',
        data: { closedAt },
        id,
        overrideAccess: true,
        req,
      })
      closed += 1
    }
  }

  return { ...saved, [CLOSED_HOLDINGS]: closed }
}

const touches = (data: Partial<Holding> | undefined, field: keyof Holding): boolean =>
  data !== undefined && field in data

const stillOpen = (closedAt: string | null | undefined): boolean =>
  closedAt === null || closedAt === undefined || closedAt === ''

const archivedOwnAccount = async (
  req: PayloadRequest,
  owner: number,
  account: RowId,
): Promise<boolean> => {
  const rows = await findOwnRows(
    req,
    'accounts',
    { and: [{ owner: { equals: owner } }, { id: { equals: account } }] },
    { archived: true },
  )

  return rows[0]?.['archived'] === true
}

const refuseOpenInArchivedAccount: CollectionBeforeValidateHook<Holding> = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  const merged: Partial<Holding> = { ...originalDoc, ...data }
  const account = rowId(merged.account)
  // A REST update can carry every field of the row, changed or not, so a key being present
  // says nothing: only a changed value counts as a move or a reopening.
  const moved =
    operation === 'create' ||
    (touches(data, 'account') && rowId(data?.account) !== rowId(originalDoc?.account))
  const reopened = touches(data, 'closedAt') && !stillOpen(originalDoc?.closedAt)

  if (
    account === null ||
    !stillOpen(merged.closedAt) ||
    !(moved || reopened) ||
    req.user === null
  ) {
    return data
  }

  const owner = effectiveOwnerId({ data, originalDoc, req })

  if (owner === null || !(await archivedOwnAccount(req, owner, account))) {
    return data
  }

  throw new ValidationError({
    collection: 'holdings',
    errors: [
      moved
        ? { message: ATTACH_REFUSAL, path: 'account' }
        : { message: REOPEN_REFUSAL, path: 'closedAt' },
    ],
    req,
  })
}

export {
  ATTACH_REFUSAL,
  CLOSED_HOLDINGS,
  closeHoldingsOnArchive,
  REOPEN_REFUSAL,
  refuseOpenInArchivedAccount,
  rowId,
  UNPINNABLE_ARCHIVE,
}
