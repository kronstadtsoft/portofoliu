import { FX_SOURCE_LABELS, FX_SOURCES } from '@portfolio/shared'
import type { CollectionConfig } from 'payload'
import { marketDataAccess } from '../access/tenant'
import { computedTitleField, isoPrefix } from '../fields/computedTitle'
import { currencyField, toOptions } from '../fields/options'
import { positiveNumber } from '../fields/positiveNumber'
import type { FxRate } from '../payload-types'

export const FxRates: CollectionConfig = {
  slug: 'fx-rates',
  access: marketDataAccess,
  admin: {
    defaultColumns: ['title', 'base', 'quote', 'rate', 'source', 'fetchedAt', 'checkedAt'],
    group: 'Market data',
    useAsTitle: 'title',
  },
  defaultSort: '-fetchedAt',
  indexes: [{ fields: ['base', 'quote', 'fetchedAt'], unique: true }],
  fields: [
    computedTitleField<FxRate>({
      description: 'Generated on save from base, quote and fetchedAt.',
      build: ({ base, fetchedAt, quote }) =>
        `${base ?? '?'}/${quote ?? '?'} @ ${isoPrefix(fetchedAt, 10)}`,
    }),
    currencyField({ name: 'base', required: true }),
    currencyField({ name: 'quote', required: true }),
    {
      name: 'rate',
      type: 'number',
      required: true,
      validate: positiveNumber('FX rate', { required: true }),
    },
    {
      name: 'source',
      type: 'select',
      options: toOptions(FX_SOURCES, FX_SOURCE_LABELS),
    },
    {
      name: 'fetchedAt',
      type: 'date',
      required: true,
      index: true,
      admin: {
        description: "The provider's value date for the rate, which is part of the unique index.",
      },
    },
    {
      name: 'checkedAt',
      type: 'date',
      required: true,
      defaultValue: () => new Date().toISOString(),
      admin: {
        description:
          'The last refresh that confirmed this rate, which is what staleness is measured against.',
      },
    },
  ],
}
