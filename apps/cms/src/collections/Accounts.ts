import { ACCOUNT_TYPE_LABELS, ACCOUNT_TYPES } from '@portfolio/shared'
import type { CollectionConfig } from 'payload'
import { tenantAccess } from '../access/tenant'
import { currencyField, toOptions } from '../fields/options'
import { normaliseOwner, stampOwner, tenantOwnerField } from '../fields/owner'
import { REQUEST_ID_INDEX, requestIdField } from '../fields/requestId'
import { closeHoldingsOnArchive } from '../hooks/accountArchive'
import { capDocuments } from '../hooks/quota'
import { refuseStaleWrite } from '../hooks/staleWrite'

export const Accounts: CollectionConfig = {
  slug: 'accounts',
  access: tenantAccess,
  admin: {
    defaultColumns: ['name', 'type', 'institution', 'currency', 'archived', 'owner'],
    group: 'Portfolio',
    useAsTitle: 'name',
  },
  hooks: {
    afterChange: [closeHoldingsOnArchive],
    beforeChange: [stampOwner],
    beforeValidate: [normaliseOwner, refuseStaleWrite, capDocuments('accounts')],
  },
  indexes: [REQUEST_ID_INDEX],
  fields: [
    requestIdField,
    tenantOwnerField(),
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'type',
      type: 'select',
      required: true,
      defaultValue: 'broker',
      options: toOptions(ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS),
    },
    {
      name: 'institution',
      type: 'text',
    },
    currencyField({
      name: 'currency',
      required: true,
      admin: {
        description: 'Currency the account itself is denominated in.',
      },
    }),
    {
      name: 'archived',
      type: 'checkbox',
      defaultValue: false,
      index: true,
      admin: {
        description:
          'Archiving is how an account is closed: every open holding in it is closed with the archive timestamp, so it leaves current totals and stays for history. Unarchiving reopens nothing — clear closedAt on each holding that is really open again. Deleting the account instead keeps the holdings open and releases them to "held directly".',
      },
    },
    {
      name: 'notes',
      type: 'textarea',
    },
  ],
}
