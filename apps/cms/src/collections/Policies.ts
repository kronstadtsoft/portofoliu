import { POLICY_STATUS_LABELS, POLICY_STATUSES } from '@portfolio/shared'
import type { CollectionConfig } from 'payload'
import { tenantAccess } from '../access/tenant'
import { toOptions } from '../fields/options'
import { normaliseOwner, stampOwner, tenantOwnerField } from '../fields/owner'
import { maxRichTextBytes } from '../fields/sizeCaps'
import { MAX_VERSIONS_PER_DOC } from '../fields/versions'
import { demoteOtherCurrent } from '../hooks/policyCurrent'
import { capDocuments } from '../hooks/quota'
import { refuseStaleWrite } from '../hooks/staleWrite'

export const Policies: CollectionConfig = {
  slug: 'policies',
  access: tenantAccess,
  admin: {
    defaultColumns: ['title', 'status', 'updatedAt', 'owner'],
    group: 'Research',
    useAsTitle: 'title',
  },
  hooks: {
    afterChange: [demoteOtherCurrent],
    beforeChange: [stampOwner],
    beforeValidate: [normaliseOwner, refuseStaleWrite, capDocuments('policies')],
  },
  versions: { maxPerDoc: MAX_VERSIONS_PER_DOC },
  fields: [
    tenantOwnerField(),
    {
      name: 'title',
      type: 'text',
      required: true,
    },
    {
      name: 'body',
      type: 'richText',
      validate: maxRichTextBytes(),
    },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'draft',
      index: true,
      options: toOptions(POLICY_STATUSES, POLICY_STATUS_LABELS),
      admin: {
        description:
          'One policy per account is current. Saving another as current archives the one that was.',
      },
    },
  ],
}
