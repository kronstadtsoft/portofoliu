import {
  canonicalTimeZone,
  DEFAULT_USER_SETTINGS,
  isTimeZone,
  LEDGER_UPSIDE_BASES,
  LEDGER_UPSIDE_BASIS_LABELS,
  MAX_ANCHORING_STREAK,
  MIN_ANCHORING_STREAK,
} from '@portfolio/shared'
import type { CollectionConfig, Endpoint } from 'payload'
import { ownerField } from '../access/owner'
import { settingsAccess } from '../access/tenant'
import { createFeed, endFeed, readFeed } from '../auth/calendarFeed'
import { currencyField, toOptions } from '../fields/options'
import { normaliseOwner, stampOwner, tenantOwnerField } from '../fields/owner'
import { MEMBER_RESEARCH_QUOTE_SYMBOLS } from '../hooks/quota'

const UNAUTHORIZED = 401

const TIME_ZONE_REFUSED =
  'Use a time zone name from the list, spelled as listed, such as Europe/Bucharest or UTC. ' +
  'An offset such as +02:00 is not a time zone.'

const mine: Endpoint = {
  path: '/mine',
  method: 'get',
  handler: async (req) => {
    if (req.user === null) {
      return Response.json(
        { errors: [{ message: 'You must be logged in to make this request.' }] },
        { status: UNAUTHORIZED },
      )
    }
    const { docs } = await req.payload.find({
      collection: 'user-settings',
      depth: 0,
      limit: 1,
      overrideAccess: false,
      req,
      where: { owner: { equals: req.user.id } },
    })
    return Response.json(docs[0] ?? { ...DEFAULT_USER_SETTINGS, owner: req.user.id, id: null })
  },
}

export { TIME_ZONE_REFUSED }

const denied = (): boolean => false

export const UserSettings: CollectionConfig = {
  slug: 'user-settings',
  access: settingsAccess,
  admin: {
    defaultColumns: ['owner', 'baseCurrency', 'priceStaleAfterMinutes', 'fxStaleAfterHours'],
    group: 'System',
    useAsTitle: 'baseCurrency',
  },
  endpoints: [mine, createFeed, endFeed, readFeed],
  hooks: {
    beforeChange: [stampOwner],
    beforeValidate: [normaliseOwner],
  },
  fields: [
    tenantOwnerField({
      unique: true,
      description: 'The account these thresholds belong to. One row per account.',
    }),
    currencyField({
      name: 'baseCurrency',
      required: true,
      defaultValue: DEFAULT_USER_SETTINGS.baseCurrency,
      admin: {
        description: 'Currency every portfolio total is converted into.',
      },
    }),
    {
      name: 'priceStaleAfterMinutes',
      type: 'number',
      required: true,
      defaultValue: DEFAULT_USER_SETTINGS.priceStaleAfterMinutes,
      min: 1,
      admin: {
        description:
          'Flagged when no refresh has succeeded in this many minutes, even on a closed market.',
      },
    },
    {
      name: 'fxStaleAfterHours',
      type: 'number',
      required: true,
      defaultValue: DEFAULT_USER_SETTINGS.fxStaleAfterHours,
      min: 1,
      admin: {
        description:
          'Flagged when no refresh has succeeded in this many hours, even over a weekend.',
      },
    },
    {
      name: 'manualValueStaleAfterDays',
      type: 'number',
      required: true,
      defaultValue: DEFAULT_USER_SETTINGS.manualValueStaleAfterDays,
      min: 1,
      admin: {
        description: 'A hand-entered holding value older than this is flagged for review.',
      },
    },
    {
      name: 'ledgerUpsideBasis',
      type: 'select',
      required: true,
      defaultValue: DEFAULT_USER_SETTINGS.ledgerUpsideBasis,
      options: toOptions(LEDGER_UPSIDE_BASES, LEDGER_UPSIDE_BASIS_LABELS),
      admin: {
        description:
          'Which number the research ledger measures the margin of safety against: the ' +
          'single value per share, or the probability-weighted value of the scenarios.',
      },
    },
    {
      name: 'anchoringStreakThreshold',
      type: 'number',
      required: true,
      defaultValue: DEFAULT_USER_SETTINGS.anchoringStreakThreshold,
      min: MIN_ANCHORING_STREAK,
      max: MAX_ANCHORING_STREAK,
      admin: {
        description:
          'How many consecutive valuation revisions must follow the preceding price move ' +
          'before the note says so.',
      },
    },
    {
      name: 'anchoringFlagEnabled',
      type: 'checkbox',
      defaultValue: DEFAULT_USER_SETTINGS.anchoringFlagEnabled,
      admin: {
        description: 'Whether that notice is shown at all on a research note.',
      },
    },
    {
      name: 'timeZone',
      type: 'text',
      required: true,
      defaultValue: DEFAULT_USER_SETTINGS.timeZone,
      hooks: {
        beforeValidate: [
          ({ value }) => (typeof value === 'string' ? (canonicalTimeZone(value) ?? value) : value),
        ],
      },
      validate: (value: unknown) =>
        typeof value === 'string' && isTimeZone(value) ? true : TIME_ZONE_REFUSED,
      admin: {
        description:
          'The zone every time, every "today" and every calendar window is shown in. ' +
          'Stored times stay in UTC.',
      },
    },
    {
      name: 'researchQuoteSymbolCap',
      type: 'number',
      required: false,
      min: 1,
      access: { create: ownerField, update: ownerField },
      admin: {
        description:
          'How many research notes this account may price at once. Left empty it is ' +
          `${MEMBER_RESEARCH_QUOTE_SYMBOLS}. Only the owner can change it.`,
      },
    },
    {
      name: 'calendarFeedHash',
      type: 'text',
      unique: true,
      index: true,
      access: { create: denied, read: denied, update: denied },
      admin: { hidden: true },
    },
    {
      name: 'calendarFeedSince',
      type: 'date',
      access: { create: denied, update: denied },
      admin: {
        readOnly: true,
        description: 'When the current calendar link was made. Empty when there is none.',
      },
    },
    {
      name: 'notes',
      type: 'textarea',
    },
  ],
}
