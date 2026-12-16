import {
  MAX_RESEARCH_CHECKLIST_ITEMS,
  RESEARCH_STATUS_LABELS,
  RESEARCH_STATUSES,
  VALUATION_METHOD_LABELS,
  VALUATION_METHODS,
} from '@portfolio/shared'
import type { CollectionConfig } from 'payload'
import { tenantAccess } from '../access/tenant'
import { buyZoneField } from '../fields/buyZone'
import { moneyField } from '../fields/money'
import { toOptions } from '../fields/options'
import { normaliseOwner, ownedByRequester, stampOwner, tenantOwnerField } from '../fields/owner'
import {
  capDocumentBytes,
  MAX_ARRAY_TEXT_LENGTH,
  MAX_SHORT_TEXT_LENGTH,
  maxRichTextBytes,
} from '../fields/sizeCaps'
import { MAX_VERSIONS_PER_DOC } from '../fields/versions'
import { stampBuyZone } from '../hooks/buyZone'
import { cascadeAlerts } from '../hooks/cascade'
import { capDocuments, capQuoteSymbols } from '../hooks/quota'
import { checkQuoteSymbolResolves, validateQuoteSymbol } from '../hooks/symbolCheck'

const PROBABILITY_TOLERANCE = 0.5

const MAX_UPDATES = 100

// The bear/base/bull trio and a few variants; the cap was 6 before and stays there.
const MAX_SCENARIOS = 6

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const probabilitySum = (rows: readonly unknown[]): number => {
  let total = 0

  for (const row of rows) {
    const probability = asRecord(row)?.['probabilityPct']
    total += typeof probability === 'number' && Number.isFinite(probability) ? probability : 0
  }

  return total
}

const sumTo100 = (value: unknown): string | true => {
  const rows = Array.isArray(value) ? value : []

  if (rows.length === 0) {
    return true
  }

  const sum = Math.round(probabilitySum(rows) * 100) / 100

  if (Math.abs(sum - 100) <= PROBABILITY_TOLERANCE) {
    return true
  }

  return `The scenario probabilities sum to ${sum}%, not 100%. They must sum to 100 within a tolerance of 0.5.`
}

export const Research: CollectionConfig = {
  slug: 'research',
  access: tenantAccess,
  admin: {
    defaultColumns: ['company', 'ticker', 'status', 'tags', 'updatedAt', 'owner'],
    group: 'Research',
    useAsTitle: 'company',
  },
  hooks: {
    afterDelete: [cascadeAlerts('research')],
    beforeChange: [stampOwner, stampBuyZone],
    beforeValidate: [
      normaliseOwner,
      capDocuments('research'),
      capQuoteSymbols,
      capDocumentBytes(),
      checkQuoteSymbolResolves(),
    ],
  },
  versions: { maxPerDoc: MAX_VERSIONS_PER_DOC },
  fields: [
    tenantOwnerField(),
    {
      name: 'company',
      type: 'text',
      required: true,
    },
    {
      name: 'ticker',
      type: 'text',
      index: true,
    },
    {
      name: 'quoteSymbol',
      type: 'text',
      index: true,
      validate: validateQuoteSymbol,
      admin: {
        description:
          'Price-feed symbol, e.g. AAPL, ASML.AS, SNN.RO. Leave empty for no live quote. Checked ' +
          'against the price sources when it is set or changed: one no source recognises is refused.',
      },
    },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'watchlist',
      options: toOptions(RESEARCH_STATUSES, RESEARCH_STATUS_LABELS),
    },
    {
      name: 'tags',
      type: 'relationship',
      relationTo: 'tags',
      hasMany: true,
      filterOptions: ownedByRequester,
    },
    {
      name: 'description',
      type: 'textarea',
      admin: {
        description: 'One paragraph: what the business actually does.',
      },
    },
    {
      name: 'thesis',
      type: 'richText',
      validate: maxRichTextBytes(),
    },
    {
      name: 'bullCase',
      type: 'richText',
      validate: maxRichTextBytes(),
    },
    {
      name: 'bearCase',
      type: 'richText',
      validate: maxRichTextBytes(),
    },
    moneyField({
      name: 'intrinsicValue',
      amountName: 'valuePerShare',
      extraFields: [
        {
          name: 'method',
          type: 'select',
          options: toOptions(VALUATION_METHODS, VALUATION_METHOD_LABELS),
        },
        {
          name: 'notes',
          type: 'textarea',
          maxLength: MAX_ARRAY_TEXT_LENGTH,
        },
      ],
    }),
    {
      name: 'revisionReason',
      type: 'text',
      admin: {
        description:
          'One line on why the valuation moved. Written fresh on each save and recorded in ' +
          "that version, so the note's timeline can say what changed and why.",
      },
    },
    buyZoneField(),
    {
      name: 'scenarios',
      type: 'array',
      maxRows: MAX_SCENARIOS,
      admin: {
        description:
          'Bear, base and bull, each with what a share is worth there. Scenario values are ' +
          "expressed in the intrinsic value's currency. Probabilities must sum to 100 within " +
          'half a point.',
      },
      validate: sumTo100,
      fields: [
        {
          name: 'name',
          type: 'text',
          required: true,
          maxLength: MAX_SHORT_TEXT_LENGTH,
        },
        {
          name: 'valuePerShare',
          type: 'number',
        },
        {
          name: 'probabilityPct',
          type: 'number',
          label: 'Probability %',
          min: 0,
          max: 100,
        },
        {
          name: 'note',
          type: 'textarea',
          maxLength: MAX_ARRAY_TEXT_LENGTH,
        },
      ],
    },
    {
      name: 'expectedReturn',
      type: 'group',
      fields: [
        {
          name: 'annualizedPct',
          type: 'number',
          label: 'Annualized %',
        },
        {
          name: 'horizonYears',
          type: 'number',
        },
        {
          name: 'notes',
          type: 'textarea',
          maxLength: MAX_ARRAY_TEXT_LENGTH,
        },
      ],
    },
    {
      name: 'checklistTemplate',
      type: 'relationship',
      relationTo: 'checklist-templates',
      filterOptions: ownedByRequester,
      admin: {
        description:
          'Which checklist this note answers. Attaching one copies its items below; changing it ' +
          'recopies them, keeping the ticks and notes of any item the two share.',
      },
    },
    {
      name: 'checklistItems',
      type: 'array',
      maxRows: MAX_RESEARCH_CHECKLIST_ITEMS,
      admin: {
        description:
          'Tick what the business demonstrably has; use the note for the evidence. Labels are ' +
          'copied from the template at attach time and stay as they were written.',
      },
      fields: [
        {
          name: 'key',
          type: 'text',
          required: true,
          maxLength: MAX_SHORT_TEXT_LENGTH,
        },
        {
          name: 'label',
          type: 'text',
          required: true,
          maxLength: MAX_SHORT_TEXT_LENGTH,
        },
        {
          name: 'checked',
          type: 'checkbox',
          defaultValue: false,
        },
        {
          name: 'note',
          type: 'textarea',
          maxLength: MAX_ARRAY_TEXT_LENGTH,
        },
      ],
    },
    {
      name: 'indicators',
      type: 'group',
      admin: {
        description: 'Latest known figures. All optional — leave blank rather than guessing.',
      },
      fields: [
        { name: 'pe', type: 'number', label: 'P/E' },
        { name: 'fcfYield', type: 'number', label: 'FCF yield %' },
        { name: 'roic', type: 'number', label: 'ROIC %' },
        { name: 'debtToEbitda', type: 'number', label: 'Debt / EBITDA' },
        { name: 'revenueCagr5y', type: 'number', label: 'Revenue CAGR 5y %' },
        { name: 'ownerEarningsYield', type: 'number', label: 'Owner earnings yield %' },
      ],
    },
    {
      name: 'updates',
      type: 'array',
      maxRows: MAX_UPDATES,
      admin: {
        description: 'Running log. Newest entries go at the bottom; the date is what orders them.',
      },
      fields: [
        {
          name: 'date',
          type: 'date',
          required: true,
        },
        {
          name: 'note',
          type: 'textarea',
          required: true,
          maxLength: MAX_ARRAY_TEXT_LENGTH,
        },
        {
          name: 'priceAtUpdate',
          type: 'number',
        },
      ],
    },
    {
      name: 'artifacts',
      type: 'join',
      collection: 'artifacts',
      on: 'research',
    },
  ],
}

export { sumTo100 }
