import type { CollectionConfig } from 'payload'
import { apiKeyAccess } from '../access/tenant'
import { endLink, mintLink, readLink } from '../auth/calendarLink'
import { normaliseOwner, stampOwner, tenantOwnerField } from '../fields/owner'

const denied = (): boolean => false

// A row of its own rather than a field of the settings: Payload writes back every field of a row
// it updates, so a settings save that overlapped the end of a link would bring the link back.
export const CalendarLinks: CollectionConfig = {
  slug: 'calendar-links',
  access: apiKeyAccess,
  admin: {
    defaultColumns: ['owner', 'createdAt'],
    group: 'System',
  },
  endpoints: [mintLink, endLink, readLink],
  hooks: {
    beforeChange: [stampOwner],
    beforeValidate: [normaliseOwner],
  },
  fields: [
    tenantOwnerField({
      unique: true,
      description: 'The account whose calendar the link shows. One link per account.',
    }),
    {
      name: 'tokenHash',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      access: { read: denied, create: denied, update: denied },
      admin: { hidden: true },
    },
  ],
}
