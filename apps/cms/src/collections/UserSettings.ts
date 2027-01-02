import {
  canonicalTimeZone,
  DEFAULT_USER_SETTINGS,
  isDriftPoints,
  isTimeZone,
  LABEL_LOCALES,
  LEDGER_UPSIDE_BASES,
  LEDGER_UPSIDE_BASIS_LABELS,
  MAX_ANCHORING_STREAK,
  MAX_DRIFT_POINTS,
  MIN_ANCHORING_STREAK,
  MIN_DRIFT_POINTS,
  readImportMemory,
  readTargets,
  SUMMARY_EMAILS,
} from '@portfolio/shared'
import type { CollectionBeforeChangeHook, CollectionConfig, Endpoint } from 'payload'
import { ownerField } from '../access/owner'
import { settingsAccess } from '../access/tenant'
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

const TARGETS_REFUSED = 'Give each category a share above zero, and make the shares add up to 100%.'

const DRIFT_REFUSED = `Use a whole number from ${MIN_DRIFT_POINTS} to ${MAX_DRIFT_POINTS}.`

const IMPORT_MEMORY_REFUSED = 'That is not what an import remembers.'

/** The phone removes the targets without naming the email, which must not come back with new ones. */
const dropDriftEmail: CollectionBeforeChangeHook = ({ data }) =>
  data['driftPoints'] === null ? { ...data, driftEmail: false } : data

export { IMPORT_MEMORY_REFUSED, TARGETS_REFUSED, TIME_ZONE_REFUSED }

export const UserSettings: CollectionConfig = {
  slug: 'user-settings',
  access: settingsAccess,
  admin: {
    defaultColumns: ['owner', 'baseCurrency', 'priceStaleAfterMinutes', 'fxStaleAfterHours'],
    group: 'System',
    useAsTitle: 'baseCurrency',
  },
  endpoints: [mine],
  hooks: {
    beforeChange: [stampOwner, dropDriftEmail],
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
      name: 'emailLanguage',
      type: 'select',
      options: toOptions(LABEL_LOCALES, { en: 'English', ro: 'Română' }),
      admin: {
        description:
          'The language of the emails about the ledger: price alerts, drifts and summaries. Empty until the member saves an alert or these ' +
          'settings on the website, and then in English.',
      },
    },
    {
      name: 'allocationTargets',
      type: 'json',
      validate: (value: unknown) =>
        value === null || value === undefined || readTargets(value) !== null
          ? true
          : TARGETS_REFUSED,
      admin: {
        description:
          'The share of everything owned this member wants in each category, in percent, such ' +
          'as {"equities": 60, "bonds": 40}. Empty when no targets are set.',
      },
    },
    {
      name: 'driftPoints',
      type: 'number',
      validate: (value: unknown) =>
        value === null || value === undefined || isDriftPoints(value) ? true : DRIFT_REFUSED,
      admin: {
        description:
          'How many percentage points a category may be from its target before the inbox says so. ' +
          'Empty for never.',
      },
    },
    {
      name: 'driftEmail',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        description: 'Whether the inbox message about a drift is also sent by email.',
      },
    },
    {
      name: 'summaryEmail',
      type: 'select',
      options: toOptions(SUMMARY_EMAILS, { weekly: 'Every week', monthly: 'Every month' }),
      admin: {
        description:
          'How often this member gets a summary of the ledger by email. Empty for never.',
      },
    },
    {
      name: 'importMemory',
      type: 'json',
      validate: (value: unknown) =>
        value === null ||
        value === undefined ||
        JSON.stringify(readImportMemory(value)) === JSON.stringify(value)
          ? true
          : IMPORT_MEMORY_REFUSED,
      admin: {
        description:
          'How this member had the lists of their brokers read, and the symbol they gave to each ' +
          'ISIN, so that the next import starts from there. Null forgets it.',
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
      name: 'notes',
      type: 'textarea',
    },
  ],
}
