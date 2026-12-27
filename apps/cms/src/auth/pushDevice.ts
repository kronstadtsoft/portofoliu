import { type PushDevice, readPushDevice } from '@portfolio/shared'
import { addDataAndFileToRequest, type Endpoint, type PayloadRequest, type Where } from 'payload'
import { BAD_REQUEST, refusal, signedInMember } from './mintKey'

const COLLECTION = 'push-devices'

/** Phones of one member. The one unseen for longest makes room for a new one. */
const DEVICES_KEPT = 10

const MALFORMED = 'That is not a phone alerts can be sent to.'

const ownedBy = (owner: number): Where => ({ owner: { equals: owner } })

const endPhoneAlerts = async (req: PayloadRequest, owner: number): Promise<void> => {
  await req.payload.db.deleteMany({ collection: COLLECTION, req, where: ownedBy(owner) })
}

const makeRoom = async (req: PayloadRequest, owner: number): Promise<void> => {
  const { docs } = await req.payload.find({
    collection: COLLECTION,
    depth: 0,
    overrideAccess: true,
    pagination: false,
    req,
    select: {},
    sort: '-updatedAt',
    where: ownedBy(owner),
  })
  const surplus = docs.slice(DEVICES_KEPT).map(({ id }) => id)
  if (surplus.length > 0) {
    await req.payload.db.deleteMany({ collection: COLLECTION, req, where: { id: { in: surplus } } })
  }
}

// The phone itself is what a token names, so its row follows whoever signed in on it last, or the
// alerts of the member before would appear on somebody else's phone. Written under the hooks,
// because those keep a row with the owner it had.
const moveDevice = async (
  req: PayloadRequest,
  owner: number,
  { token, platform, locale }: PushDevice,
): Promise<boolean> => {
  const { docs } = await req.payload.find({
    collection: COLLECTION,
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    req,
    select: {},
    where: { token: { equals: token } },
  })
  const id = docs[0]?.id
  if (id === undefined) {
    return false
  }
  await req.payload.db.updateOne({
    collection: COLLECTION,
    data: { owner, platform, locale, updatedAt: new Date().toISOString() },
    id,
    req,
    returning: false,
  })
  return true
}

const storeDevice = async (
  req: PayloadRequest,
  owner: number,
  device: PushDevice,
): Promise<void> => {
  if (!(await moveDevice(req, owner, device))) {
    try {
      await req.payload.create({
        collection: COLLECTION,
        data: { owner, ...device },
        depth: 0,
        overrideAccess: true,
        req,
      })
    } catch (error) {
      // Another request of the same phone may have stored it a moment ago.
      if (!(await moveDevice(req, owner, device))) {
        throw error
      }
    }
  }
  await makeRoom(req, owner)
}

/** Sends the member's price alerts to this phone too. The app repeats it at each start. */
const registerDevice: Endpoint = {
  path: '/register',
  method: 'post',
  handler: async (req) => {
    const member = signedInMember(req)
    if (member instanceof Response) {
      return member
    }
    await addDataAndFileToRequest(req)
    const device = readPushDevice(req.data)
    if (device === null) {
      return refusal(MALFORMED, BAD_REQUEST)
    }
    await storeDevice(req, member.id, device)
    return Response.json({ ok: true })
  },
}

const forgetDevice: Endpoint = {
  path: '/forget',
  method: 'post',
  handler: async (req) => {
    const member = signedInMember(req)
    if (member instanceof Response) {
      return member
    }
    await addDataAndFileToRequest(req)
    const token = (req.data as { token?: unknown } | undefined)?.token
    if (typeof token !== 'string' || token === '') {
      return refusal(MALFORMED, BAD_REQUEST)
    }
    await req.payload.db.deleteMany({
      collection: COLLECTION,
      req,
      where: { and: [ownedBy(member.id), { token: { equals: token } }] },
    })
    return Response.json({ ok: true })
  },
}

export { DEVICES_KEPT, endPhoneAlerts, forgetDevice, registerDevice }
