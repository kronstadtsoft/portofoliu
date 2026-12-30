import { PRICE_SOURCE_LABELS, PRICE_SOURCES } from '@portfolio/shared'
import type { CollectionConfig } from 'payload'
import { readOwnSymbolPrices } from '../access/priceFetchLog'
import { marketDataAccess } from '../access/tenant'
import { currencyField, toOptions } from '../fields/options'
import { positiveNumber } from '../fields/positiveNumber'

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
    },
    {
      name: 'price',
      type: 'number',
      required: true,
      validate: positiveNumber('Price', { required: true }),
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
      name: 'splitAt',
      type: 'date',
      admin: {
        description: 'The latest split the source reported in the month before this quote.',
      },
    },
    {
      name: 'splitRatio',
      type: 'number',
      validate: positiveNumber('Split ratio', { required: false }),
      admin: {
        description: 'Shares after that split for each share before it.',
      },
    },
    {
      name: 'dividendDay',
      type: 'date',
      admin: {
        description:
          'The latest ex-dividend day the source reported, kept for about three months: a dividend ' +
          'often arrives weeks after it.',
      },
    },
    {
      name: 'dividendAmount',
      type: 'number',
      validate: positiveNumber('Dividend', { required: false }),
      admin: {
        description:
          'For one unit, in the currency of the price, before tax. Empty when its unit is in doubt.',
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
