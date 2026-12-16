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
  'That account is archived, and archiving an account closes the positions it holds. ' +
  'A holding cannot sit open in it: unarchive the account first, or leave the holding ' +
  'held directly by clearing the account.'

const REOPEN_REFUSAL =
  'This holding sits in an archived account, which holds no open positions. Unarchive the ' +
  'account first — unarchiving reopens nothing by itself — and then clear closedAt on the ' +
  'holdings that are really open again.'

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
  const moved = operation === 'create' || touches(data, 'account')

  if (
    account === null ||
    !stillOpen(merged.closedAt) ||
    !(moved || touches(data, 'closedAt')) ||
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
  UNPINNABLE_ARCHIVE,
}
