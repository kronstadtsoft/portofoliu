import { PUSH_LOCALES, PUSH_PLATFORMS } from '@portfolio/shared'
import type { CollectionConfig } from 'payload'
import { sessionOnly } from '../access/apiKey'
import { machineReach } from '../access/surface'
import { machineTenantAccess, readOwnRows } from '../access/tenant'
import { forgetDevice, registerDevice } from '../auth/pushDevice'
import { normaliseOwner, stampOwner, tenantOwnerField } from '../fields/owner'

const denied = (): boolean => false

export const PushDevices: CollectionConfig = {
  slug: 'push-devices',
  dbName: 'push_devices',
  labels: { singular: 'Phone with alerts', plural: 'Phones with alerts' },
  access: {
    create: denied,
    read: sessionOnly(readOwnRows),
    update: denied,
    delete: sessionOnly(machineTenantAccess.delete ?? denied),
  },
  admin: {
    defaultColumns: ['owner', 'platform', 'createdAt'],
    group: 'System',
    description: 'Phones on which a member turned price alerts on.',
  },
  endpoints: [registerDevice, forgetDevice],
  hooks: {
    beforeChange: [stampOwner],
    beforeValidate: [normaliseOwner],
  },
  fields: [
    tenantOwnerField({ description: 'The account whose price alerts the phone receives.' }),
    { name: 'platform', type: 'select', options: [...PUSH_PLATFORMS], required: true },
    {
      name: 'token',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      // Only the price worker needs it, to address the phone.
      access: { read: ({ req }) => machineReach(req.user), create: denied, update: denied },
      admin: { hidden: true },
    },
    { name: 'locale', type: 'select', options: [...PUSH_LOCALES], required: true },
  ],
}
