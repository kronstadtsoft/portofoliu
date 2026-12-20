import { API_KEY_SCOPE_LABELS, API_KEY_SCOPES, MAX_API_KEY_LABEL } from '@portfolio/shared'
import type { CollectionConfig } from 'payload'
import { apiKeyAccess } from '../access/tenant'
import {
  approvalNeeds,
  approve,
  endConnectionOfKey,
  grant,
  pruneConnections,
  retire,
} from '../auth/mcpGrant'
import { mint } from '../auth/mintKey'
import { toOptions } from '../fields/options'
import { normaliseOwner, stampOwner, tenantOwnerField } from '../fields/owner'
import { capDocuments } from '../hooks/quota'

const denied = (): boolean => false

export const ApiKeys: CollectionConfig = {
  slug: 'api-keys',
  access: apiKeyAccess,
  admin: {
    defaultColumns: ['label', 'scope', 'owner', 'lastUsedAt'],
    group: 'System',
    useAsTitle: 'label',
  },
  endpoints: [mint, grant, approvalNeeds, approve, retire, pruneConnections],
  hooks: {
    afterDelete: [endConnectionOfKey],
    beforeChange: [stampOwner],
    beforeValidate: [normaliseOwner, capDocuments('api-keys')],
  },
  fields: [
    tenantOwnerField({
      description: 'The account this key acts as. Set at mint, never changed.',
    }),
    {
      name: 'label',
      type: 'text',
      required: true,
      maxLength: MAX_API_KEY_LABEL,
      admin: {
        description: 'What this key is for, so you know which one to revoke.',
      },
    },
    {
      name: 'scope',
      type: 'select',
      required: true,
      options: toOptions(API_KEY_SCOPES, API_KEY_SCOPE_LABELS),
      admin: {
        description:
          'A read key is refused every write. Neither scope reaches another account, ' +
          'whoever minted it.',
      },
    },
    {
      name: 'keyPrefix',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      access: {
        create: denied,
        update: denied,
      },
      admin: {
        description: 'The first characters of the key, which is how a request finds this row.',
      },
    },
    {
      name: 'keyHash',
      type: 'text',
      required: true,
      access: {
        read: denied,
        create: denied,
        update: denied,
      },
      admin: {
        hidden: true,
      },
    },
    {
      name: 'grantTxn',
      type: 'text',
      unique: true,
      index: true,
      access: {
        create: denied,
        update: denied,
      },
      admin: {
        readOnly: true,
        description:
          'The one consent transaction this connection was approved under. Empty on a key ' +
          'minted from Settings.',
      },
    },
    {
      name: 'grantClient',
      type: 'text',
      index: true,
      access: {
        create: denied,
        update: denied,
      },
      admin: {
        readOnly: true,
        description:
          'The registered application this key belongs to. Reconnecting the same one replaces ' +
          'this key. Empty on a key minted from Settings.',
      },
    },
    {
      name: 'lastUsedAt',
      type: 'date',
      access: {
        create: denied,
        update: denied,
      },
      admin: {
        readOnly: true,
        description: 'Written after the response, at most once every five minutes.',
      },
    },
  ],
}
