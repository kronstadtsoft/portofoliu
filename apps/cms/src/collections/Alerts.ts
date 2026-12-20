import {
  ALERT_RULE_LABELS,
  ALERT_RULES,
  type AlertRule,
  currencyRequiredMessage,
  DEFAULT_ALERT_COOLDOWN_HOURS,
  isPriceAlertRule,
  MIN_ALERT_COOLDOWN_HOURS,
  THRESHOLD_ALERT_RULES,
} from '@portfolio/shared'
import type { CollectionBeforeValidateHook, CollectionConfig } from 'payload'
import { ValidationError } from 'payload'
import { machineField } from '../access/owner'
import { machineTenantAccess } from '../access/tenant'
import { currencyField, toOptions } from '../fields/options'
import {
  effectiveOwnerId,
  findOwnRows,
  normaliseOwner,
  ownedByRequester,
  ownerIdOf,
  stampOwner,
  tenantOwnerField,
} from '../fields/owner'
import { REQUEST_ID_INDEX, requestIdField } from '../fields/requestId'
import { capDocuments } from '../hooks/quota'

const NEEDS_THRESHOLD = new Set<AlertRule>(THRESHOLD_ALERT_RULES)

const refuse = (
  req: Parameters<CollectionBeforeValidateHook>[0]['req'],
  message: string,
  path: string,
) => {
  throw new ValidationError({
    collection: 'alerts',
    errors: [{ message, path }],
    req,
  })
}

const merged = (data: unknown, originalDoc: unknown): Record<string, unknown> => ({
  ...(originalDoc as Record<string, unknown> | undefined),
  ...(data as Record<string, unknown> | undefined),
})

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const finiteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const hasBuyZone = (note: Record<string, unknown>): boolean => {
  const zone = asRecord(note['buyZone'])

  return zone !== null && (finiteNumber(zone['low']) || finiteNumber(zone['high']))
}

const requireOneSubject: CollectionBeforeValidateHook = ({ data, originalDoc, req }) => {
  const row = merged(data, originalDoc)
  const research = ownerIdOf(row['research'] ?? null)
  const holding = ownerIdOf(row['holding'] ?? null)

  if (research === null && holding === null) {
    refuse(req, 'An alert watches something — pick a research note or a holding.', 'research')
  }

  if (research !== null && holding !== null) {
    refuse(
      req,
      'An alert watches one thing. Clear either the research note or the holding.',
      'holding',
    )
  }

  return data
}

const requireThreshold: CollectionBeforeValidateHook = ({ data, originalDoc, req }) => {
  const row = merged(data, originalDoc)
  const rule = row['rule'] as AlertRule | undefined
  const threshold = row['threshold']
  const size = typeof threshold === 'number' && Number.isFinite(threshold) ? threshold : null
  const set = size !== null

  if (rule !== undefined && NEEDS_THRESHOLD.has(rule) && !set) {
    refuse(
      req,
      `The "${ALERT_RULE_LABELS[rule]}" rule needs a number to compare against.`,
      'threshold',
    )
  }

  if (rule === 'enters-buy-zone' && set) {
    refuse(
      req,
      'The buy-zone rule reads the zone written on the research note, so it takes no threshold.',
      'threshold',
    )
  }

  if (rule !== undefined && NEEDS_THRESHOLD.has(rule) && size !== null && size <= 0) {
    refuse(
      req,
      isPriceAlertRule(rule)
        ? 'A price to cross has to be greater than zero. No quote crosses zero or less, so ' +
            'the alert would never fire.'
        : 'A percentage move has to be greater than zero. A threshold of zero or less is met ' +
            'by every quote, including one that did not move at all.',
      'threshold',
    )
  }

  return data
}

const requireCurrency: CollectionBeforeValidateHook = ({ data, originalDoc, req }) => {
  const row = merged(data, originalDoc)
  const rule = row['rule'] as AlertRule | undefined
  const currency = row['currency']
  const set = typeof currency === 'string' && currency !== ''

  if (isPriceAlertRule(rule) && !set) {
    refuse(req, currencyRequiredMessage(rule), 'currency')
  }

  if (rule === 'enters-buy-zone' && set) {
    refuse(
      req,
      'The buy-zone rule reads the currency written on the zone, so it takes no currency.',
      'currency',
    )
  }

  if (rule === 'day-move-exceeds-pct' && set) {
    refuse(
      req,
      'The day-move rule compares a percentage, which no currency applies to.',
      'currency',
    )
  }

  return data
}

const hasNonEmptyText = (value: unknown): boolean =>
  typeof value === 'string' && value.trim() !== ''

const validateHoldingEligibility = async (
  req: Parameters<CollectionBeforeValidateHook>[0]['req'],
  owner: number,
  holdingId: number,
): Promise<void> => {
  const holdings = await findOwnRows(
    req,
    'holdings',
    { and: [{ owner: { equals: owner } }, { id: { equals: holdingId } }] },
    { closedAt: true, lifecycle: true, symbol: true, valuation: true },
  )
  const [holding] = holdings

  if (holding === undefined) {
    return
  }

  if (holding['valuation'] !== 'price-feed') {
    refuse(
      req,
      'Alerts only watch price-feed holdings. Switch this holding to price-feed with a symbol ' +
        'before activating an alert on it.',
      'holding',
    )
  }

  if (holding['closedAt'] !== null && holding['closedAt'] !== undefined) {
    refuse(
      req,
      'This holding is closed, so an alert on it cannot fire. Reopen the holding or pause the ' +
        'alert instead.',
      'holding',
    )
  }

  if (holding['lifecycle'] === 'delisted') {
    refuse(
      req,
      'This holding is marked delisted, so an alert on it cannot fire. Pause the alert or update ' +
        'the holding lifecycle first.',
      'holding',
    )
  }

  if (!hasNonEmptyText(holding['symbol'])) {
    refuse(
      req,
      'This holding has no price-feed symbol, so an alert on it cannot fire. Add a symbol before ' +
        'activating this alert.',
      'holding',
    )
  }
}

const requireEligibleSubject: CollectionBeforeValidateHook = async ({ data, originalDoc, req }) => {
  const row = merged(data, originalDoc)
  const rule = row['rule'] as AlertRule | undefined
  const research = ownerIdOf(row['research'] ?? null)
  const holding = ownerIdOf(row['holding'] ?? null)

  if (rule === 'enters-buy-zone' && holding !== null) {
    refuse(
      req,
      'The buy-zone rule reads the zone written on a research note, and a holding has none. ' +
        'Point it at the research note, or pick a price rule for the holding.',
      'holding',
    )
  }

  // Pausing an existing alert (active: false) must always succeed, even if the underlying
  // holding was later closed or delisted or the research note lost its quote symbol.
  if (row['active'] === false) {
    return data
  }

  const owner = effectiveOwnerId({ data, originalDoc, req })
  if (owner === null) {
    return data
  }

  if (research !== null) {
    const notes = await findOwnRows(
      req,
      'research',
      { and: [{ owner: { equals: owner } }, { id: { equals: research } }] },
      { buyZone: true, quoteSymbol: true },
    )
    const [note] = notes

    if (note !== undefined) {
      if (rule === 'enters-buy-zone' && !hasBuyZone(note)) {
        refuse(
          req,
          'This note has no buy zone, so "enters-buy-zone" can never fire against it. Give the ' +
            'note a buy zone with at least one edge before pointing this alert at it.',
          'research',
        )
      }

      if (!hasNonEmptyText(note['quoteSymbol'])) {
        refuse(
          req,
          'This research note has no quote symbol, so an alert on it cannot fire. Set a quote ' +
            'symbol on the note before activating this alert.',
          'research',
        )
      }
    }
  }

  if (holding !== null) {
    await validateHoldingEligibility(req, owner, holding)
  }

  return data
}

export const Alerts: CollectionConfig = {
  slug: 'alerts',
  access: machineTenantAccess,
  admin: {
    defaultColumns: ['rule', 'research', 'holding', 'active', 'lastFiredAt', 'owner'],
    group: 'Research',
    useAsTitle: 'rule',
  },
  hooks: {
    beforeChange: [stampOwner],
    beforeValidate: [
      normaliseOwner,
      capDocuments('alerts'),
      requireOneSubject,
      requireThreshold,
      requireCurrency,
      requireEligibleSubject,
    ],
  },
  indexes: [REQUEST_ID_INDEX],
  fields: [
    requestIdField,
    tenantOwnerField(),
    {
      name: 'research',
      type: 'relationship',
      relationTo: 'research',
      index: true,
      filterOptions: ownedByRequester,
      admin: {
        description: 'The note this alert watches. Exactly one of research or holding is set.',
      },
    },
    {
      name: 'holding',
      type: 'relationship',
      relationTo: 'holdings',
      index: true,
      filterOptions: ownedByRequester,
      admin: {
        description: 'The holding this alert watches, by its price-feed symbol.',
      },
    },
    {
      name: 'rule',
      type: 'select',
      required: true,
      defaultValue: 'enters-buy-zone',
      options: toOptions(ALERT_RULES, ALERT_RULE_LABELS),
      admin: {
        description:
          'What has to happen. Every rule fires on a crossing, not on a state: the price has ' +
          'to arrive from the other side of the line since the previous evaluation.',
      },
    },
    {
      name: 'threshold',
      type: 'number',
      admin: {
        description:
          'The price to cross, or the percentage move from the previous close. Required by ' +
          'every rule but the buy-zone one, which reads the zone on the note instead.',
      },
    },
    currencyField({
      name: 'currency',
      admin: {
        description:
          'The currency the threshold is quoted in. Required by the two crossing rules, and ' +
          'never compared against a quote in another currency. The buy-zone rule reads the ' +
          "zone's own currency, and a percentage move has none.",
      },
    }),
    {
      name: 'active',
      type: 'checkbox',
      defaultValue: true,
      index: true,
      admin: {
        description: 'Only active alerts are evaluated by the prices worker.',
      },
    },
    {
      name: 'lastFiredAt',
      type: 'date',
      access: { create: machineField, update: machineField },
      admin: {
        readOnly: true,
        description:
          'When this alert last fired. Written by the prices worker; a member cannot move it, ' +
          'because moving it would reset the cooldown.',
      },
    },
    {
      name: 'cooldownHours',
      type: 'number',
      required: true,
      defaultValue: DEFAULT_ALERT_COOLDOWN_HOURS,
      min: MIN_ALERT_COOLDOWN_HOURS,
      admin: {
        description: `How long the alert stays quiet after it fires. ${DEFAULT_ALERT_COOLDOWN_HOURS} hours is a week.`,
      },
    },
  ],
}
