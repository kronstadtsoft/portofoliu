import {
  DEFAULT_USER_SETTINGS,
  POLICY_TITLE,
  policySkeletonDoc,
  STARTER_CHECKLIST_TEMPLATES,
} from '@portfolio/shared'
import type { PayloadRequest } from 'payload'

type OwnedCollection = 'checklist-templates' | 'policies' | 'user-settings'

const lacksOwnedRow = async (
  collection: OwnedCollection,
  userId: number,
  req: PayloadRequest,
): Promise<boolean> => {
  const { totalDocs } = await req.payload.count({
    collection,
    overrideAccess: true,
    req,
    where: { owner: { equals: userId } },
  })
  return totalDocs === 0
}

const provisionSettings = async (userId: number, req: PayloadRequest): Promise<void> => {
  if (await lacksOwnedRow('user-settings', userId, req)) {
    await req.payload.create({
      collection: 'user-settings',
      data: { ...DEFAULT_USER_SETTINGS, owner: userId },
      overrideAccess: true,
      req,
    })
  }
}

const provisionPolicy = async (userId: number, req: PayloadRequest): Promise<void> => {
  if (await lacksOwnedRow('policies', userId, req)) {
    await req.payload.create({
      collection: 'policies',
      data: { body: policySkeletonDoc(), owner: userId, status: 'current', title: POLICY_TITLE },
      overrideAccess: true,
      req,
    })
  }
}

const provisionChecklistTemplates = async (userId: number, req: PayloadRequest): Promise<void> => {
  if (await lacksOwnedRow('checklist-templates', userId, req)) {
    for (const template of STARTER_CHECKLIST_TEMPLATES) {
      await req.payload.create({
        collection: 'checklist-templates',
        data: { ...template, items: [...template.items], owner: userId },
        overrideAccess: true,
        req,
      })
    }
  }
}

// The `owner` relationship is validated with a `users` read that obeys access control even
// under overrideAccess, so `req` must carry the account itself as its user. Each act checks
// first, so a second call on a provisioned account writes nothing.
const provisionAccount = async (userId: number, req: PayloadRequest): Promise<void> => {
  await provisionSettings(userId, req)
  await provisionPolicy(userId, req)
  await provisionChecklistTemplates(userId, req)
}

export { provisionAccount }
