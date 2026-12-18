import {
  describeError,
  MS_PER_DAY,
  SUSPENDED_ACCOUNT_MONTHS,
  UNVERIFIED_ACCOUNT_DAYS,
} from '@portfolio/shared'
import type { Endpoint, PayloadRequest, Where } from 'payload'
import { machineReach } from '../access/surface'
import { FORBIDDEN, NOT_ALLOWED, refusal } from '../auth/mintKey'
import { SYSTEM_ERASURE } from './erasureLedger'

const SUSPENDED_BATCH = 10

const MULTI_STATUS = 207

const neverConfirmed = (now: Date): Where => ({
  and: [
    { role: { equals: 'member' } },
    { or: [{ _verified: { equals: false } }, { _verified: { exists: false } }] },
    {
      createdAt: {
        less_than: new Date(now.getTime() - UNVERIFIED_ACCOUNT_DAYS * MS_PER_DAY).toISOString(),
      },
    },
  ],
})

const longSuspended = (now: Date): Where[] => {
  const before = new Date(now)
  before.setUTCMonth(before.getUTCMonth() - SUSPENDED_ACCOUNT_MONTHS)
  return [
    { role: { equals: 'member' } },
    { status: { equals: 'suspended' } },
    { suspendedAt: { less_than: before.toISOString() } },
  ]
}

// The listing can be minutes old by the time an account's turn comes, and an erasure cannot be
// undone, so each account is checked again just before it is erased.
const stillLongSuspended = async (req: PayloadRequest, id: number, now: Date): Promise<boolean> =>
  (await req.payload.db.findOne({
    collection: 'users',
    req,
    where: { and: [{ id: { equals: id } }, ...longSuspended(now)] },
  })) !== null

// An address that never used its link was never provisioned and owns no row, so one statement
// removes them all; junk signups can arrive far faster than the erasure chain could keep up.
const deleteNeverConfirmed = async (req: PayloadRequest, now: Date): Promise<number> => {
  const where = neverConfirmed(now)
  const { totalDocs } = await req.payload.count({
    collection: 'users',
    overrideAccess: true,
    req,
    where,
  })
  if (totalDocs > 0) {
    await req.payload.db.deleteMany({ collection: 'users', req, where })
  }
  return totalDocs
}

// Called daily by portfolio-prices. A suspended account holds a ledger, so it goes through the
// full erasure chain — recorded and swept like any other — ten a call to stay inside the D1
// query budget.
const purgeExpiredAccounts: Endpoint = {
  path: '/account-retention/purge',
  method: 'post',
  handler: async (req) => {
    if (!machineReach(req.user)) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }

    const now = new Date()
    const unconfirmed = await deleteNeverConfirmed(req, now)
    const { docs, totalDocs } = await req.payload.find({
      collection: 'users',
      depth: 0,
      limit: SUSPENDED_BATCH,
      overrideAccess: true,
      req,
      select: { email: true },
      where: { and: longSuspended(now) },
    })
    const erased: number[] = []
    const failed: { readonly userId: number; readonly error: string }[] = []

    for (const { id } of docs) {
      try {
        if (!(await stillLongSuspended(req, id, now))) {
          continue
        }
        await req.payload.delete({
          collection: 'users',
          context: { [SYSTEM_ERASURE]: true },
          id,
          overrideAccess: true,
          req,
        })
        erased.push(id)
      } catch (error) {
        failed.push({ error: describeError(error), userId: id })
      }
    }

    return Response.json(
      { unconfirmed, erased, failed, remaining: totalDocs - docs.length },
      { status: failed.length > 0 ? MULTI_STATUS : 200 },
    )
  },
}

export { purgeExpiredAccounts }
