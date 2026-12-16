import type { CollectionConfig } from 'payload'
import { machineField } from '../access/owner'
import { alertEventAccess } from '../access/tenant'
import { currencyField } from '../fields/options'
import { normaliseOwner, ownedByRequester, stampOwner, tenantOwnerField } from '../fields/owner'

const MACHINE_WRITES = { update: machineField }

export const AlertEvents: CollectionConfig = {
  slug: 'alert-events',
  access: alertEventAccess,
  admin: {
    defaultColumns: ['message', 'firedAt', 'acknowledgedAt', 'owner'],
    group: 'Research',
    useAsTitle: 'message',
  },
  defaultSort: '-firedAt',
  indexes: [{ fields: ['owner', 'firedAt'] }],
  hooks: {
    beforeChange: [stampOwner],
    beforeValidate: [normaliseOwner],
  },
  fields: [
    tenantOwnerField(),
    {
      name: 'alert',
      type: 'relationship',
      relationTo: 'alerts',
      index: true,
      access: MACHINE_WRITES,
      filterOptions: ownedByRequester,
      admin: {
        description: 'The rule that fired. Deleting the rule leaves the event standing.',
      },
    },
    {
      name: 'firedAt',
      type: 'date',
      required: true,
      index: true,
      access: MACHINE_WRITES,
    },
    {
      name: 'message',
      type: 'text',
      required: true,
      access: MACHINE_WRITES,
      admin: {
        description:
          'One human sentence, written at the moment the rule fired. It is a snapshot, not a ' +
          'template: an event still reads correctly years later, after the rule that produced ' +
          'it has been edited or deleted.',
      },
    },
    {
      name: 'price',
      type: 'number',
      access: MACHINE_WRITES,
      admin: {
        description: 'The price that tripped the rule.',
      },
    },
    currencyField({
      name: 'currency',
      access: MACHINE_WRITES,
    }),
    {
      name: 'acknowledgedAt',
      type: 'date',
      index: true,
      admin: {
        description:
          'When the member cleared it from the inbox. The only field on this row a member may ' +
          'write.',
      },
    },
  ],
}
