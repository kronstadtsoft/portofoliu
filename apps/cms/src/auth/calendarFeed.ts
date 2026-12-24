import { isFeedToken, mintFeedToken, sha256Hex } from '@portfolio/shared'
import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from 'payload'
import { authedByKey } from '../access/apiKey'
import { isTenantWriter } from '../access/tenant'
import type { UserSetting } from '../payload-types'
import { carriesFrontDoorSecret } from './frontDoor'
import { FORBIDDEN, NOT_ALLOWED, NOT_SIGNED_IN, refusal, UNAUTHORIZED } from './mintKey'

const NOT_FOUND = 404

const NO_FEED = 'No calendar has that link.'

const MS_PER_DAY = 86_400_000

const PAST_DAYS = 365

// A calendar app reads the whole feed each time, so it stays small enough to build in one request.
const FEED_LIMIT = 1000

const settingsWhere = async (
  req: PayloadRequest,
  where: Parameters<PayloadRequest['payload']['find']>[0]['where'],
): Promise<UserSetting | null> => {
  const { docs } = await req.payload.find({
    collection: 'user-settings',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
    ...(where === undefined ? {} : { where }),
  })
  return docs[0] ?? null
}

/** The member's settings row, or why this caller may not change its link. */
const ownSettings = async (req: PayloadRequest): Promise<UserSetting | Response> => {
  const holder = req.user
  if (holder === null || holder.collection !== 'users') {
    return refusal(NOT_SIGNED_IN, UNAUTHORIZED)
  }
  if (authedByKey(holder) || !isTenantWriter(holder)) {
    return refusal(NOT_ALLOWED, FORBIDDEN)
  }
  const settings = await settingsWhere(req, { owner: { equals: holder.id } })
  return settings ?? refusal(NOT_ALLOWED, FORBIDDEN)
}

const storeFeed = (req: PayloadRequest, id: number, hash: string | null) => {
  const calendarFeedSince = hash === null ? null : new Date().toISOString()
  return req.payload
    .update({
      collection: 'user-settings',
      id,
      data: { calendarFeedHash: hash, calendarFeedSince },
      depth: 0,
      overrideAccess: true,
      req,
    })
    .then(() => calendarFeedSince)
}

/** Makes the member's calendar link, and ends the one before it. The token is shown only here. */
const createFeed: Endpoint = {
  path: '/calendar-feed',
  method: 'post',
  handler: async (req) => {
    const settings = await ownSettings(req)
    if (settings instanceof Response) {
      return settings
    }
    const token = mintFeedToken()
    const since = await storeFeed(req, settings.id, await sha256Hex(token))
    return Response.json({ token, since }, { status: 201 })
  },
}

const endFeed: Endpoint = {
  path: '/calendar-feed',
  method: 'delete',
  handler: async (req) => {
    const settings = await ownSettings(req)
    if (settings instanceof Response) {
      return settings
    }
    await storeFeed(req, settings.id, null)
    return Response.json({ since: null })
  },
}

/**
 * What a calendar app sees. The link is often given to another company's calendar, so this holds
 * the titles, days and types of events: no notes, holdings or amounts.
 */
const readFeed: Endpoint = {
  path: '/calendar-feed/read',
  method: 'post',
  handler: async (req) => {
    if (!(await carriesFrontDoorSecret(req.headers))) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }
    await addDataAndFileToRequest(req)
    const token = (req.data as { token?: unknown } | undefined)?.token
    const settings = isFeedToken(token)
      ? await settingsWhere(req, { calendarFeedHash: { equals: await sha256Hex(token) } })
      : null
    if (settings === null) {
      return refusal(NO_FEED, NOT_FOUND)
    }
    const owner = typeof settings.owner === 'object' ? settings.owner.id : settings.owner
    const member = await req.payload.findByID({
      collection: 'users',
      depth: 0,
      disableErrors: true,
      id: owner,
      overrideAccess: true,
      req,
    })
    if (!isTenantWriter(member)) {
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
      sort: '-date',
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

export { createFeed, endFeed, readFeed }
