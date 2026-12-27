import type { Access, CollectionAfterDeleteHook, CollectionConfig } from 'payload'
import { sessionOnly } from '../access/apiKey'
import { isOwner } from '../access/owner'
import { apiKeyUsageAccess } from '../access/tenant'
import { confirm, renewRecoveryCodes, start, status, stop } from '../auth/twoStep'
import { sendNotice } from '../email/send'
import { twoStepOffEmail } from '../email/templates'
import { normaliseOwner, ownerIdOf, stampOwner, tenantOwnerField } from '../fields/owner'

const denied = (): boolean => false

// The way back for a member who lost the phone and every recovery code, once support knows who
// they are. Never on the owner's own row: a borrowed browser must not be enough to turn it off.
const ownerForOthers: Access = ({ req }) =>
  isOwner(req.user) ? { owner: { not_equals: req.user?.id ?? 0 } } : false

const tellTheMember: CollectionAfterDeleteHook = async ({ doc, req }) => {
  const { confirmedAt, owner } = doc as { confirmedAt?: string | null; owner?: unknown }
  // A setup nobody finished was never on.
  const id = confirmedAt ? ownerIdOf(owner) : null
  const user =
    id === null
      ? null
      : await req.payload.findByID({
          collection: 'users',
          depth: 0,
          disableErrors: true,
          id,
          overrideAccess: true,
          req,
          select: { name: true, email: true },
        })
  if (user !== null) {
    sendNotice(req, user.email, twoStepOffEmail({ user }))
  }
}

const secretField = { read: denied, create: denied, update: denied }

// A row of its own rather than fields of the user: Payload writes back every field of a row it
// updates, so a save that overlapped a sign-in would make a spent code work again.
export const TwoStep: CollectionConfig = {
  slug: 'two-step',
  dbName: 'two_step',
  labels: { singular: 'Two-step sign-in', plural: 'Two-step sign-ins' },
  access: { ...apiKeyUsageAccess, delete: sessionOnly(ownerForOthers) },
  admin: {
    defaultColumns: ['owner', 'confirmedAt'],
    group: 'System',
    description:
      'Members who sign in with a code from an app as well, or began to set it up. Deleting a row turns it off for that member.',
  },
  endpoints: [status, start, confirm, stop, renewRecoveryCodes],
  hooks: {
    afterDelete: [tellTheMember],
    beforeChange: [stampOwner],
    beforeValidate: [normaliseOwner],
  },
  fields: [
    tenantOwnerField({
      unique: true,
      description: 'The account that signs in with a second step.',
    }),
    {
      name: 'confirmedAt',
      type: 'date',
      admin: {
        readOnly: true,
        description: 'When it was turned on. Empty while it is being set up.',
      },
    },
    {
      name: 'secret',
      type: 'text',
      required: true,
      access: secretField,
      admin: { hidden: true },
    },
    {
      name: 'recoveryCodes',
      type: 'text',
      access: secretField,
      admin: { hidden: true },
    },
    {
      name: 'lastStep',
      type: 'number',
      required: true,
      defaultValue: 0,
      access: secretField,
      admin: { hidden: true },
    },
    {
      name: 'recoveredSession',
      type: 'text',
      access: secretField,
      admin: { hidden: true },
    },
    {
      name: 'attempts',
      type: 'number',
      required: true,
      defaultValue: 0,
      access: secretField,
      admin: { hidden: true },
    },
    {
      name: 'windowStartedAt',
      type: 'date',
      access: secretField,
      admin: { hidden: true },
    },
  ],
}
