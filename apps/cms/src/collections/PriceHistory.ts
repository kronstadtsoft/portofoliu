import type { CollectionConfig } from 'payload'
import { readOwnSymbolHistory } from '../access/priceFetchLog'
import { marketDataAccess } from '../access/tenant'
import { currencyField } from '../fields/options'

/**
 * One row for each symbol that a member holds or held: its close on each day. The nightly job
 * writes the whole series again, because a split changes every close before it. A member reads
 * the symbols of their own holdings only, since the list of rows says what others hold.
 */
export const PriceHistory: CollectionConfig = {
  slug: 'price-history',
  access: { ...marketDataAccess, read: readOwnSymbolHistory },
  admin: {
    defaultColumns: ['symbol', 'currency', 'updatedAt'],
    group: 'Market data',
    useAsTitle: 'symbol',
  },
  defaultSort: 'symbol',
  fields: [
    { name: 'symbol', type: 'text', required: true, unique: true },
    currencyField({ name: 'currency', required: true }),
    {
      name: 'days',
      type: 'json',
      required: true,
      admin: {
        description:
          'The close of each day that has one, by YYYY-MM-DD, for one unit of today: later splits are taken out, dividends are not.',
      },
    },
    {
      name: 'payouts',
      type: 'json',
      admin: {
        description:
          'Each dividend for one unit of today, by its ex-dividend day, or null when its amount is in doubt. Empty until the first night that reads them.',
      },
    },
  ],
}
