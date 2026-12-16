import { LEDGER_UPSIDE_BASES, LEDGER_UPSIDE_BASIS_LABELS } from '@portfolio/shared'
import type { FieldAccess, NamedGroupField } from 'payload'
import { currencyField, toOptions } from './options'

const NO_ONE: FieldAccess = () => false

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const numberAt = (value: Record<string, unknown>, key: string): number | null => {
  const held = value[key]

  return typeof held === 'number' && Number.isFinite(held) ? held : null
}

const buyZoneField = (): NamedGroupField => ({
  name: 'buyZone',
  type: 'group',
  admin: {
    description:
      'The price range at which this note says the business is worth buying. Written by hand ' +
      'and stamped with the valuation it was derived from, so a zone that outlives its ' +
      'valuation says so instead of quietly staying actionable.',
  },
  fields: [
    {
      name: 'low',
      type: 'number',
      admin: {
        description: 'The lower edge, in the currency below. Per share.',
      },
    },
    {
      name: 'high',
      type: 'number',
      admin: {
        description: 'The upper edge. Must not sit below the lower edge.',
      },
    },
    currencyField({
      name: 'currency',
      admin: {
        description:
          'The currency both edges are quoted in. A quote in another currency is never ' +
          'compared with this zone.',
      },
    }),
    {
      name: 'rationaleNote',
      type: 'textarea',
      admin: {
        description: 'Why this range, in one paragraph.',
      },
    },
    {
      name: 'derivedFromValue',
      type: 'group',
      admin: {
        description:
          'The effective valuation at the moment the zone was last written: the point value ' +
          'per share when there is one, otherwise the probability-weighted scenario value.',
      },
      fields: [
        {
          name: 'value',
          type: 'number',
        },
        {
          name: 'basis',
          type: 'select',
          options: toOptions(LEDGER_UPSIDE_BASES, LEDGER_UPSIDE_BASIS_LABELS),
        },
      ],
    },
    {
      name: 'stale',
      type: 'checkbox',
      access: { create: NO_ONE, update: NO_ONE },
      admin: {
        readOnly: true,
        description:
          'Set by the CMS when the valuation moved after the zone was written. No client may ' +
          'write it: it is recomputed on every save of the note.',
      },
    },
  ],
  validate: (value) => {
    if (!isRecord(value)) {
      return true
    }

    const low = numberAt(value, 'low')
    const high = numberAt(value, 'high')

    if ((low !== null || high !== null) && typeof value['currency'] !== 'string') {
      return 'A buy zone needs a currency — a price range without one cannot be compared with a quote.'
    }

    if (low !== null && high !== null && low > high) {
      return 'The low edge of the buy zone must not sit above the high edge.'
    }

    return true
  },
})

export { buyZoneField }
