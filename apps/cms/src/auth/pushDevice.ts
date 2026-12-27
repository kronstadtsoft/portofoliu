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

// The phone itself is what a token names, so it follows whoever signed in on it last: the row of
// the member before goes, or their alerts would appear on somebody else's phone.
const storeDevice = async (
  req: PayloadRequest,
  owner: number,
  device: PushDevice,
): Promise<void> => {
  const { payload } = req
  await payload.db.deleteMany({
    collection: COLLECTION,
    req,
    where: { token: { equals: device.token } },
  })
  const { docs } = await payload.find({
    collection: COLLECTION,
    depth: 0,
    overrideAccess: true,
    pagination: false,
    req,
    select: {},
    sort: '-createdAt',
    where: ownedBy(owner),
  })
  const surplus = docs.slice(DEVICES_KEPT - 1).map(({ id }) => id)
  if (surplus.length > 0) {
    await payload.db.deleteMany({ collection: COLLECTION, req, where: { id: { in: surplus } } })
  }
  await payload.create({
    collection: COLLECTION,
    data: { owner, ...device },
    depth: 0,
    overrideAccess: true,
    req,
  })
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
