import { MAX_CHECKLIST_TEMPLATE_ITEMS } from '@portfolio/shared'
import type { CollectionConfig } from 'payload'
import { tenantAccess } from '../access/tenant'
import { normaliseOwner, stampOwner, tenantOwnerField } from '../fields/owner'
import { capDocuments } from '../hooks/quota'
import { refuseStaleWrite } from '../hooks/staleWrite'

export const ChecklistTemplates: CollectionConfig = {
  slug: 'checklist-templates',
  access: tenantAccess,
  admin: {
    defaultColumns: ['name', 'description', 'updatedAt', 'owner'],
    group: 'Research',
    useAsTitle: 'name',
  },
  hooks: {
    beforeChange: [stampOwner],
    beforeValidate: [normaliseOwner, refuseStaleWrite, capDocuments('checklist-templates')],
  },
  fields: [
    tenantOwnerField(),
    {
      name: 'name',
      type: 'text',
      required: true,
      admin: {
        description: 'What this checklist is for, e.g. “Quality compounder”.',
      },
    },
    {
      name: 'description',
      type: 'textarea',
      admin: {
        description: 'One paragraph: the reading this checklist belongs to.',
      },
    },
    {
      name: 'items',
      type: 'array',
      maxRows: MAX_CHECKLIST_TEMPLATE_ITEMS,
      admin: {
        description:
          'The tests a note is asked. A note copies these when the template is attached, so ' +
          'editing them here never rewrites a note that already carries them.',
      },
      fields: [
        {
          name: 'key',
          type: 'text',
          required: true,
          admin: {
            description:
              'Stable identifier. Ticks and notes are carried across templates by this key, so ' +
              'renaming it starts the item afresh.',
          },
        },
        {
          name: 'label',
          type: 'text',
          required: true,
        },
        {
          name: 'hint',
          type: 'text',
          admin: {
            description:
              'Optional note to self about what this item is really asking. It stays with ' +
              'the template — a note that copies the item does not copy the hint.',
          },
        },
      ],
    },
  ],
}
