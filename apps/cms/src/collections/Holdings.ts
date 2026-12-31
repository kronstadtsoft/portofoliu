import {
  closeDateProblem,
  EXPOSURE_SHAPES,
  type ExposureField,
  FUND_CONTENTS_SHAPE,
  HOLDING_KIND_LABELS,
  HOLDING_KINDS,
  HOLDING_LIFECYCLE_LABELS,
  HOLDING_LIFECYCLES,
  isExposure,
  isFundContents,
  isSplitDecisions,
  isSplitRatios,
  LIABILITY_SIGN_RULE,
  SPLIT_DECISIONS_SHAPE,
  SPLIT_RATIOS_SHAPE,
  VALUATION_SOURCE_LABELS,
  VALUATION_SOURCES,
} from '@portfolio/shared'
import type { CollectionConfig, JSONField } from 'payload'
import { tenantAccess } from '../access/tenant'
import { importHoldings } from '../auth/importHoldings'
import { moneyField } from '../fields/money'
import { toOptions } from '../fields/options'
import { normaliseOwner, ownedByRequester, stampOwner, tenantOwnerField } from '../fields/owner'
import { REQUEST_ID_INDEX, requestIdField } from '../fields/requestId'
import { MAX_VERSIONS_PER_DOC } from '../fields/versions'
import { refuseOpenInArchivedAccount } from '../hooks/accountArchive'
import { removeDependents } from '../hooks/ledgerDelete'
import { guardLiability } from '../hooks/liability'
import { stampLifecycleChange } from '../hooks/lifecycle'
import { capDocuments } from '../hooks/quota'
import { refuseStaleWrite } from '../hooks/staleWrite'
import {
  checkSymbolResolves,
  recordUnverifiedSymbol,
  validateQuoteSymbol,
} from '../hooks/symbolCheck'
import { settleValuationMode } from '../hooks/valuationMode'
import type { Holding } from '../payload-types'

const MIN_UNIT_MULTIPLIER = 0.000_001

const closedOnRealDay = (value: unknown, { previousValue }: { previousValue?: unknown }) =>
  value === null || value === undefined || value === previousValue
    ? true
    : (closeDateProblem(value, new Date()) ?? true)

const shownFor =
  (source: Holding['valuation']) =>
  (data: Partial<Holding>): boolean =>
    data.valuation === source

/** Written by the member or their assistant. What is missing from 100 is not known. */
const exposureField = (name: ExposureField, description: string): JSONField => ({
  name,
  type: 'json',
  validate: (value: unknown) =>
    value === null || value === undefined || isExposure(name, value) ? true : EXPOSURE_SHAPES[name],
  admin: { description },
})

export const Holdings: CollectionConfig = {
  slug: 'holdings',
  endpoints: [importHoldings],
  access: tenantAccess,
  // Calendar entries and alerts show the name of a holding, never everything a fund owns.
  defaultPopulate: { contents: false },
  admin: {
    defaultColumns: ['name', 'account', 'kind', 'valuation', 'symbol', 'quantity', 'owner'],
    group: 'Portfolio',
    useAsTitle: 'name',
  },
  hooks: {
    afterChange: [recordUnverifiedSymbol],
    beforeDelete: [removeDependents('holding')],
    beforeChange: [stampOwner, stampLifecycleChange],
    beforeValidate: [
      normaliseOwner,
      refuseStaleWrite,
      capDocuments('holdings'),
      guardLiability,
      settleValuationMode,
      refuseOpenInArchivedAccount,
      checkSymbolResolves(),
    ],
  },
  versions: { maxPerDoc: MAX_VERSIONS_PER_DOC },
  indexes: [REQUEST_ID_INDEX],
  fields: [
    requestIdField,
    tenantOwnerField(),
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'account',
      type: 'relationship',
      relationTo: 'accounts',
      filterOptions: ownedByRequester,
      admin: {
        description:
          'The bank or brokerage account the position sits in. Left empty for anything held directly — property, gold in a safe. An archived account holds no open positions: a holding cannot be attached to one, and archiving closes the holdings already in it.',
      },
    },
    {
      name: 'kind',
      type: 'select',
      required: true,
      defaultValue: 'stock',
      options: toOptions(HOLDING_KINDS, HOLDING_KIND_LABELS),
      admin: {
        description:
          'What the position is. Every kind but liability is an asset and counts toward gross ' +
          'assets. A liability is what is owed — a mortgage, a loan, a card balance — and ' +
          `nothing prices it, so it is valued by hand. ${LIABILITY_SIGN_RULE} No amount ` +
          'anywhere on a holding may be negative.',
      },
    },
    {
      name: 'valuation',
      type: 'select',
      required: true,
      defaultValue: 'manual',
      options: toOptions(VALUATION_SOURCES, VALUATION_SOURCE_LABELS),
      admin: {
        description:
          'Where the current value comes from: a fetched price, or a figure entered by hand. ' +
          'This is the switch — changing it clears whichever of symbol and manual value the ' +
          'new mode does not use, in the same save.',
      },
    },
    {
      name: 'lifecycle',
      type: 'select',
      required: true,
      index: true,
      defaultValue: 'active',
      options: toOptions(HOLDING_LIFECYCLES, HOLDING_LIFECYCLE_LABELS),
      admin: {
        description:
          'What the security itself is doing, set by hand and never inferred from a failed ' +
          'fetch. Suspended keeps valuing the position from the last quote and refreshing it. ' +
          'Delisted stops the stored quote counting toward net worth altogether — switch the ' +
          'holding to manual with a terminal amount, zero included, to record what it ended ' +
          'up worth. Leave it active when you simply do not know: an unrefreshed price already ' +
          'says so.',
      },
    },
    {
      name: 'lifecycleChangedAt',
      type: 'date',
      access: {
        create: () => false,
        update: () => false,
      },
      admin: {
        readOnly: true,
        description: 'Stamped by the server whenever lifecycle changes. Not set by the caller.',
      },
    },
    {
      name: 'symbol',
      type: 'text',
      index: true,
      validate: validateQuoteSymbol,
      admin: {
        condition: shownFor('price-feed'),
        description:
          'Price-feed symbol, e.g. AAPL, ASML.AS, GC=F. Checked against the price sources when ' +
          'it is first set and whenever it changes: one no source recognises is refused. If no ' +
          'source can be reached at all the write is accepted and the unchecked symbol is ' +
          'recorded in the price fetch log.',
      },
    },
    {
      name: 'unitMultiplier',
      type: 'number',
      defaultValue: 1,
      min: MIN_UNIT_MULTIPLIER,
      admin: {
        condition: shownFor('price-feed'),
        description:
          'value = price × quantity × unitMultiplier — e.g. gold held in grams against a USD/troy-ounce feed needs 0.0321507. Must be positive: a zero would value the position at zero and look like a real number.',
      },
    },
    {
      name: 'quantity',
      type: 'number',
      required: true,
      defaultValue: 1,
      min: 0,
    },
    moneyField({
      name: 'costBasis',
      admin: {
        description:
          'Total amount paid, not per unit. An informational snapshot, not P&L-grade accounting. ' +
          'Never negative.',
      },
    }),
    moneyField({
      name: 'manualValue',
      admin: {
        condition: shownFor('manual'),
        description:
          'Used instead of a price feed for property, cash and anything unquoted. On a ' +
          'liability it is the balance still owed, and it is positive there too — never a ' +
          'negative asset.',
      },
    }),
    {
      name: 'closedAt',
      type: 'date',
      index: true,
      validate: closedOnRealDay,
      admin: {
        description:
          'Set when the position is sold or closed, and set for every open holding when its account is archived. Kept for history, excluded from current totals. It cannot be cleared while the account is archived.',
      },
    },
    {
      name: 'splitDecisions',
      type: 'json',
      validate: (value: unknown) => (isSplitDecisions(value) ? true : SPLIT_DECISIONS_SHAPE),
      admin: {
        description:
          'What the member chose for each stock split of the symbol, keyed by the split time: ' +
          '"applied" when the quantity was multiplied by the split ratio, "kept" when it was left.',
      },
    },
    {
      name: 'splitRatios',
      type: 'json',
      validate: (value: unknown) => (isSplitRatios(value) ? true : SPLIT_RATIOS_SHAPE),
      admin: {
        description:
          'Shares after each answered split for each share before it, keyed by the split time. ' +
          'Prices forget a split after about a month, and a return still needs its ratio.',
      },
    },
    {
      name: 'dividendSkipped',
      type: 'date',
      admin: {
        description:
          'The latest ex-dividend day the member said not to record. Earlier ones stay quiet too.',
      },
    },
    exposureField('sectors', 'Percent of the holding in each sector, by the names the app uses.'),
    exposureField('countries', 'Percent of the holding in each country, by its two-letter code.'),
    {
      name: 'contents',
      type: 'json',
      validate: (value: unknown) =>
        value === null || value === undefined || isFundContents(value) ? true : FUND_CONTENTS_SHAPE,
      admin: {
        description: 'The largest companies of a fund, from a file that the member brought.',
      },
    },
    {
      name: 'notes',
      type: 'textarea',
    },
  ],
}
