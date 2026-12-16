import { MS_PER_DAY } from '@portfolio/shared'
import type { CollectionConfig, Endpoint } from 'payload'
import { readOwnSymbolLog, redactForMembers } from '../access/priceFetchLog'
import { machineReach } from '../access/surface'
import { marketDataAccess } from '../access/tenant'
import { FORBIDDEN, NOT_ALLOWED, refusal } from '../auth/mintKey'
import { computedTitleField, isoPrefix } from '../fields/computedTitle'
import type { PriceFetchLog as PriceFetchLogDoc } from '../payload-types'

const RETENTION_DAYS = 90

const prune: Endpoint = {
  path: '/prune',
  method: 'post',
  handler: async (req) => {
    if (!machineReach(req.user)) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }

    const before = new Date(Date.now() - RETENTION_DAYS * MS_PER_DAY).toISOString()
    const expired = { at: { less_than: before } }
    const { totalDocs } = await req.payload.count({
      collection: 'price-fetch-log',
      overrideAccess: true,
      req,
      where: expired,
    })

    await req.payload.db.deleteMany({ collection: 'price-fetch-log', req, where: expired })

    return Response.json({ before, deleted: totalDocs })
  },
}

export const PriceFetchLog: CollectionConfig = {
  slug: 'price-fetch-log',
  access: { ...marketDataAccess, read: readOwnSymbolLog },
  endpoints: [prune],
  admin: {
    defaultColumns: ['title', 'symbol', 'source', 'ok', 'at', 'message'],
    group: 'Market data',
    useAsTitle: 'title',
  },
  defaultSort: '-at',
  indexes: [{ fields: ['symbol', 'at'] }],
  fields: [
    computedTitleField<PriceFetchLogDoc>({
      description: 'Generated on save from symbol, source, ok and at.',
      build: ({ at, ok, source, symbol }) =>
        `${symbol ?? '?'} ${source ?? '?'} ${ok === true ? 'ok' : 'fail'} ${isoPrefix(at, 16)}`,
    }),
    {
      name: 'symbol',
      type: 'text',
      index: true,
    },
    {
      name: 'source',
      type: 'text',
    },
    {
      name: 'ok',
      type: 'checkbox',
    },
    {
      name: 'message',
      type: 'textarea',
      hooks: {
        afterRead: [redactForMembers],
      },
    },
    {
      name: 'at',
      type: 'date',
      index: true,
    },
  ],
}
