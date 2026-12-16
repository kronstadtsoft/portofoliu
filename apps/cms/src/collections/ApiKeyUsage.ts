import type { CollectionConfig } from 'payload'
import { apiKeyUsageAccess } from '../access/tenant'
import { normaliseOwner, stampOwner, tenantOwnerField } from '../fields/owner'

export const ApiKeyUsage: CollectionConfig = {
  slug: 'api-key-usage',
  access: apiKeyUsageAccess,
  admin: {
    defaultColumns: ['day', 'apiKey', 'operations', 'owner'],
    group: 'System',
    useAsTitle: 'day',
  },
  hooks: {
    beforeChange: [stampOwner],
    beforeValidate: [normaliseOwner],
  },
  fields: [
    tenantOwnerField({
      description: 'The account these operations were charged to.',
    }),
    {
      name: 'apiKey',
      type: 'relationship',
      relationTo: 'api-keys',
      required: true,
      index: true,
      admin: {
        readOnly: true,
        description:
          'The key that made them. Revoking a key empties this rather than the row: the ' +
          'operations still happened and the day still counts them.',
      },
    },
    {
      name: 'day',
      type: 'text',
      required: true,
      index: true,
      admin: {
        readOnly: true,
        description: 'The UTC day, as YYYY-MM-DD. The count resets at midnight UTC.',
      },
    },
    {
      name: 'operations',
      type: 'number',
      required: true,
      defaultValue: 0,
      admin: {
        readOnly: true,
        description: 'One per request this key authenticated. Preflights are not operations.',
      },
    },
  ],
}
