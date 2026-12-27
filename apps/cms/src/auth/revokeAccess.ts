import type { AccessAfterChange } from '@portfolio/shared'
import type { PayloadRequest } from 'payload'
import { mcpGrantErasure } from '../env'
import { revokeGrantsOf } from '../hooks/cascade'
import { endPhoneAlerts } from './pushDevice'

// What a reset, and a change that ends every connection, writes onto the user row: Payload's own
// `users API-Key` stops working with the password it outlived.
const NO_PAYLOAD_API_KEY = { apiKey: null, apiKeyIndex: null, enableAPIKey: false } as const

// The member's API keys, the calendar link, the phones that receive alerts, the Payload API key on the user row, and the assistant
// connections that ride on them. Pinned to the owner whose password is being replaced, like the
// erasure's deletes.
// 'keys-only' when the keys are gone but the assistant connections could not be ended.
const revokeAccess = async (
  req: PayloadRequest,
  owner: number,
): Promise<Exclude<AccessAfterChange, 'kept'>> => {
  await req.payload.db.deleteMany({
    collection: 'api-keys',
    req,
    where: { owner: { equals: owner } },
  })
  await req.payload.db.deleteMany({
    collection: 'calendar-links',
    req,
    where: { owner: { equals: owner } },
  })
  await endPhoneAlerts(req, owner)
  await req.payload.db.updateOne({
    collection: 'users',
    data: NO_PAYLOAD_API_KEY,
    id: owner,
    req,
    returning: false,
  })
  return (await revokeGrantsOf(mcpGrantErasure, owner, req)) ? 'ended' : 'keys-only'
}

export { revokeAccess }
