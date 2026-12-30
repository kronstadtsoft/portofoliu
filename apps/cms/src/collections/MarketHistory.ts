import type { CollectionConfig } from 'payload'
import { marketDataAccess } from '../access/tenant'

/**
 * One row for each daily series: an index with its dividends, or a currency against the euro.
 * The nightly job writes the whole series again, because a new dividend changes every close
 * before it. A row for each day would be thousands of writes a night for the same answer.
 */
export const MarketHistory: CollectionConfig = {
  slug: 'market-history',
  access: marketDataAccess,
  admin: {
    defaultColumns: ['series', 'updatedAt'],
    group: 'Market data',
    useAsTitle: 'series',
  },
  defaultSort: 'series',
  fields: [
    {
      name: 'series',
      type: 'text',
      required: true,
      unique: true,
      admin: { description: 'An index the app compares with, or EUR- and a currency.' },
    },
    {
      name: 'days',
      type: 'json',
      required: true,
      admin: { description: 'A value for each day that has one, by YYYY-MM-DD.' },
    },
  ],
}
