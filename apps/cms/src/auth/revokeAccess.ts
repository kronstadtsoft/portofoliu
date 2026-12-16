import type { PayloadRequest } from 'payload'
import { mcpGrantErasure } from '../env'
import { revokeGrantsOf } from '../hooks/cascade'

// The member's API keys, and the assistant connections that ride on them. Pinned to the owner
// whose password is being replaced, like the erasure's deletes.
const revokeAccess = async (req: PayloadRequest, owner: number): Promise<void> => {
  await req.payload.db.deleteMany({
    collection: 'api-keys',
    req,
    where: { owner: { equals: owner } },
  })
  await revokeGrantsOf(mcpGrantErasure, owner, req)
}

export { revokeAccess }
