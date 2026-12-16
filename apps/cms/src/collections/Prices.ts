import { PRICE_SOURCE_LABELS, PRICE_SOURCES } from '@portfolio/shared'
import type { CollectionConfig } from 'payload'
import { readOwnSymbolPrices } from '../access/priceFetchLog'
import { marketDataAccess } from '../access/tenant'
import { currencyField, toOptions } from '../fields/options'

export const Prices: CollectionConfig = {
  slug: 'prices',
  access: { ...marketDataAccess, read: readOwnSymbolPrices },
  admin: {
    defaultColumns: ['symbol', 'price', 'currency', 'source', 'fetchedAt', 'checkedAt'],
    group: 'Market data',
    useAsTitle: 'symbol',
  },
  defaultSort: '-fetchedAt',
  indexes: [{ fields: ['symbol', 'fetchedAt'], unique: true }],
  fields: [
    {
      name: 'symbol',
      type: 'text',
      required: true,
      index: true,
    },
    {
      name: 'price',
      type: 'number',
      required: true,
    },
    currencyField({ name: 'currency', required: true }),
    {
      name: 'source',
      type: 'select',
      options: toOptions(PRICE_SOURCES, PRICE_SOURCE_LABELS),
    },
    {
      name: 'fetchedAt',
      type: 'date',
      required: true,
      index: true,
      admin: {
        description: "The provider's quote time, which is part of the unique index.",
      },
    },
    {
      name: 'checkedAt',
      type: 'date',
      required: true,
      defaultValue: () => new Date().toISOString(),
      admin: {
        description:
          'The last refresh that confirmed this price, which is what staleness is measured against.',
      },
    },
  ],
}
