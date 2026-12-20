import type { CollectionBeforeValidateHook, CollectionConfig } from 'payload'
import { writable } from '../access/apiKey'
import { crossTenantReach } from '../access/surface'
import { readOwnRows, readOwnVersions } from '../access/tenant'
import { currencyField } from '../fields/options'
import { normaliseOwner, stampOwner, tenantOwnerField } from '../fields/owner'
import { MAX_SNAPSHOT_BREAKDOWN_BYTES, maxJsonBytes } from '../fields/sizeCaps'
import type { Snapshot } from '../payload-types'

const truncateToMidnightUtc: CollectionBeforeValidateHook<Snapshot> = ({ data }) => {
  if (data?.date === undefined || data.date === null) {
    return data
  }

  const parsed = new Date(data.date)

  if (Number.isNaN(parsed.getTime())) {
    return data
  }

  parsed.setUTCHours(0, 0, 0, 0)

  return { ...data, date: parsed.toISOString() }
}

export const Snapshots: CollectionConfig = {
  slug: 'snapshots',
  // Written by the prices worker and the owner's admin only: a member reads their own series
  // but cannot forge, rewrite or delete the history their net worth is drawn from.
  access: {
    create: writable(({ req }) => crossTenantReach(req)),
    read: readOwnRows,
    readVersions: readOwnVersions,
    update: writable(({ req }) => crossTenantReach(req)),
    delete: writable(({ req }) => crossTenantReach(req)),
  },
  admin: {
    defaultColumns: ['date', 'totalValue', 'baseCurrency', 'owner'],
    group: 'Portfolio',
    useAsTitle: 'date',
  },
  defaultSort: '-date',
  // Uniqueness is per tenant, not global: every account keeps its own net-worth series
  // and two tenants both have a row for today.
  indexes: [{ fields: ['owner', 'date'], unique: true }],
  hooks: {
    beforeChange: [stampOwner],
    beforeValidate: [normaliseOwner, truncateToMidnightUtc],
  },
  fields: [
    tenantOwnerField(),
    {
      name: 'date',
      type: 'date',
      required: true,
      index: true,
      admin: {
        date: {
          pickerAppearance: 'dayOnly',
        },
        description:
          'One snapshot per day per account. Written by the prices worker. Whatever time of day is sent is truncated to midnight UTC on save — that is what makes the (owner, date) unique index mean "one per day" over REST as well as in the admin. This is a key, not an observation time: the row for the current day is rewritten on every run, and when its valuation was actually taken is updatedAt.',
      },
    },
    currencyField({
      name: 'baseCurrency',
      required: true,
      admin: {
        description: 'The base currency in force when the snapshot was taken.',
      },
    }),
    {
      name: 'totalValue',
      type: 'number',
      required: true,
      admin: {
        description: 'Net worth in baseCurrency, closed positions excluded.',
      },
    },
    {
      name: 'valuedCount',
      type: 'number',
      admin: {
        description:
          'How many open holdings carried a value on the day. Written by the prices worker.',
      },
    },
    {
      name: 'unvaluedCount',
      type: 'number',
      admin: {
        description:
          'How many open holdings could not be valued. A day with a higher count than another is more degraded; consumers filter on this instead of parsing breakdown.',
      },
    },
    {
      name: 'breakdown',
      type: 'json',
      validate: maxJsonBytes(MAX_SNAPSHOT_BREAKDOWN_BYTES),
      admin: {
        description: 'Per-category and per-holding values behind the total.',
        components: { Field: '/components/JsonView#JsonView' },
      },
    },
  ],
}
