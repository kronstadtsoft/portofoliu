import { isFeedToken, mintFeedToken, sha256Hex } from '@portfolio/shared'
import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from 'payload'
import { authedByKey } from '../access/apiKey'
import { isTenantWriter } from '../access/tenant'
import { sendNotice } from '../email/send'
import { calendarLinkEmail } from '../email/templates'
import { MEMBER_DOCUMENT_QUOTAS, OWNER_CEILING_FACTOR } from '../hooks/quota'
import { carriesFrontDoorSecret } from './frontDoor'
import { FORBIDDEN, NOT_ALLOWED, NOT_SIGNED_IN, refusal, UNAUTHORIZED } from './mintKey'

const NOT_FOUND = 404

const NO_FEED = 'No calendar has that link.'

const MS_PER_DAY = 86_400_000

const PAST_DAYS = 365

// Above the owner account's allowance of events, which is ten times a member's.
const FEED_LIMIT = MEMBER_DOCUMENT_QUOTAS.events * OWNER_CEILING_FACTOR

const UNAVAILABLE = 'That link could not be made. Try again.'

const SERVER_ERROR = 500

const LINK_KEPT = 'The link could not be turned off, and still works. Try again.'

type Member = NonNullable<PayloadRequest['user']> & { collection: 'users' }

/** The member in a browser session, or the refusal for anyone else. */
function memberOf(req: PayloadRequest): Member | Response {
  const holder = req.user
  if (holder === null || holder.collection !== 'users') {
    return refusal(NOT_SIGNED_IN, UNAUTHORIZED)
  }
  return authedByKey(holder) || !isTenantWriter(holder)
    ? refusal(NOT_ALLOWED, FORBIDDEN)
    : (holder as Member)
}

// One write replaces the secret, so a replacement that fails leaves the old link working.
async function storeLink(req: PayloadRequest, owner: number, tokenHash: string): Promise<void> {
  const collection = 'calendar-links'
  const { docs } = await req.payload.find({
    collection,
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    req,
    where: { owner: { equals: owner } },
  })
  const id = docs[0]?.id
  await (id === undefined
    ? req.payload.create({
        collection,
        data: { owner, tokenHash },
        depth: 0,
        overrideAccess: true,
        req,
      })
    : req.payload.update({
        collection,
        id,
        data: { tokenHash },
        depth: 0,
        overrideAccess: true,
        req,
      }))
}

/**
 * Makes the member's calendar link, and ends the one before it. The token is shown only here.
 * Unlike an API key it asks for no password: it opens titles and dates, never the ledger, and the
 * member gets an email about it.
 */
const mintLink: Endpoint = {
  path: '/mint',
  method: 'post',
  handler: async (req) => {
    const member = memberOf(req)
    if (member instanceof Response) {
      return member
    }
    const token = mintFeedToken()
    try {
      await storeLink(req, member.id, await sha256Hex(token))
    } catch (error) {
      req.payload.logger.error({ msg: 'making a calendar link failed', err: error })
      return refusal(UNAVAILABLE, SERVER_ERROR)
    }
    sendNotice(req, member.email, calendarLinkEmail({ user: member }))
    return Response.json({ token }, { status: 201 })
  },
}

/** Ends whichever link the member has, so a page opened before the last change can still end it. */
const endLink: Endpoint = {
  path: '/end',
  method: 'post',
  handler: async (req) => {
    const member = memberOf(req)
    if (member instanceof Response) {
      return member
    }
    try {
      await req.payload.db.deleteMany({
        collection: 'calendar-links',
        req,
        where: { owner: { equals: member.id } },
      })
    } catch (error) {
      req.payload.logger.error({ msg: 'ending a calendar link failed', err: error })
      return refusal(LINK_KEPT, SERVER_ERROR)
    }
    return Response.json({ ok: true })
  },
}

const ownerOf = async (req: PayloadRequest, token: string): Promise<number | null> => {
  const { docs } = await req.payload.find({
    collection: 'calendar-links',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    req,
    where: { tokenHash: { equals: await sha256Hex(token) } },
  })
  const owner = docs[0]?.owner
  if (owner === undefined) {
    return null
  }
  const id = typeof owner === 'object' ? owner.id : owner
  const member = await req.payload.findByID({
    collection: 'users',
    depth: 0,
    disableErrors: true,
    id,
    overrideAccess: true,
    req,
  })
  return isTenantWriter(member) ? id : null
}

/**
 * What a calendar app sees. The link is often given to another company's calendar, so this holds
 * the titles, days and types of events: no notes, holdings or amounts.
 */
const readLink: Endpoint = {
  path: '/read',
  method: 'post',
  handler: async (req) => {
    if (!(await carriesFrontDoorSecret(req.headers))) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }
    await addDataAndFileToRequest(req)
    const token = (req.data as { token?: unknown } | undefined)?.token
    const owner = isFeedToken(token) ? await ownerOf(req, token) : null
    if (owner === null) {
      return refusal(NO_FEED, NOT_FOUND)
    }
    const { docs } = await req.payload.find({
      collection: 'events',
      depth: 0,
      limit: FEED_LIMIT,
      overrideAccess: true,
      pagination: false,
      req,
      select: { title: true, date: true, type: true, done: true, updatedAt: true },
      sort: 'date',
      where: {
        and: [
          { owner: { equals: owner } },
          {
            date: {
              greater_than_equal: new Date(Date.now() - PAST_DAYS * MS_PER_DAY).toISOString(),
            },
          },
        ],
      },
    })
    return Response.json({
      events: docs.map(({ id, title, date, type, done, updatedAt }) => ({
        id,
        title,
        date,
        type,
        done: done === true,
        updatedAt,
      })),
    })
  },
}

export { endLink, mintLink, readLink }
