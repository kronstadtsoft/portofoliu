import { TRANSACTION_TYPE_LABELS, TRANSACTION_TYPES } from '@portfolio/shared'
import type { CollectionConfig } from 'payload'
import { tenantAccess } from '../access/tenant'
import { importTransactions } from '../auth/importTransactions'
import { currencyField, toOptions } from '../fields/options'
import { normaliseOwner, ownedByRequester, stampOwner, tenantOwnerField } from '../fields/owner'
import { REQUEST_ID_INDEX, requestIdField } from '../fields/requestId'
import { capDocuments } from '../hooks/quota'
import { refuseStaleWrite } from '../hooks/staleWrite'
import { applyTrade, planTrade, settleTransaction } from '../hooks/trade'

export const Transactions: CollectionConfig = {
  slug: 'transactions',
  access: tenantAccess,
  admin: {
    defaultColumns: ['date', 'type', 'holding', 'quantity', 'amount', 'currency', 'owner'],
    group: 'Portfolio',
  },
  defaultSort: '-date',
  endpoints: [importTransactions],
  hooks: {
    afterChange: [applyTrade],
    beforeChange: [stampOwner],
    beforeValidate: [
      normaliseOwner,
      refuseStaleWrite,
      capDocuments('transactions'),
      settleTransaction,
      planTrade,
    ],
  },
  indexes: [REQUEST_ID_INDEX],
  fields: [
    requestIdField,
    tenantOwnerField(),
    {
      name: 'holding',
      type: 'relationship',
      relationTo: 'holdings',
      required: true,
      filterOptions: ownedByRequester,
      access: { update: () => false },
    },
    {
      name: 'type',
      type: 'select',
      required: true,
      options: toOptions(TRANSACTION_TYPES, TRANSACTION_TYPE_LABELS),
    },
    {
      name: 'date',
      type: 'date',
      required: true,
      index: true,
      admin: {
        date: { pickerAppearance: 'dayOnly' },
        description: 'The day it happened, saved as midnight UTC.',
      },
    },
    {
      name: 'quantity',
      type: 'number',
      min: 0,
      admin: { description: 'The units bought or sold. Empty for anything that is not a trade.' },
    },
    {
      name: 'amount',
      type: 'number',
      required: true,
      min: 0,
      admin: {
        description:
          'The total, never negative: what a purchase cost with its fees, what a sale brought ' +
          'after them, what was received as income, or what was paid as a fee.',
      },
    },
    currencyField({ name: 'currency', required: true }),
    {
      name: 'taxWithheld',
      type: 'number',
      min: 0,
      admin: {
        description:
          'The tax kept back from a dividend or from interest, in the same currency. It is not ' +
          'part of the amount. Empty when it is not known.',
      },
    },
    {
      name: 'changesHolding',
      type: 'checkbox',
      defaultValue: true,
      access: { update: () => false },
      admin: {
        description:
          'Whether recording this trade changed the quantity and cost of the holding. Off when ' +
          'the holding already included it. Correcting or deleting an entry never changes the ' +
          'holding.',
      },
    },
    {
      name: 'notes',
      type: 'textarea',
    },
  ],
}
