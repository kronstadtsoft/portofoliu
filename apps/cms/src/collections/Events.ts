import {
  EVENT_REPEAT_LABELS,
  EVENT_REPEATS,
  EVENT_TYPE_LABELS,
  EVENT_TYPES,
  type EventType,
} from '@portfolio/shared'
import type { CollectionBeforeValidateHook, CollectionConfig } from 'payload'
import { ValidationError } from 'payload'
import { tenantAccess } from '../access/tenant'
import { toOptions } from '../fields/options'
import { normaliseOwner, ownedByRequester, stampOwner, tenantOwnerField } from '../fields/owner'
import { REQUEST_ID_INDEX, requestIdField } from '../fields/requestId'
import { addNextRepeat } from '../hooks/eventRepeat'
import { capDocuments } from '../hooks/quota'
import { refuseStaleWrite } from '../hooks/staleWrite'
import type { Event as EventDoc } from '../payload-types'

const LINKED_EVENT_TYPES = new Set<EventType>(['earnings', 'ex-dividend', 'agm', 'guidance'])

const requireSubject: CollectionBeforeValidateHook<EventDoc> = ({ data, originalDoc, req }) => {
  const merged: Partial<EventDoc> = { ...originalDoc, ...data }

  if (merged.type === undefined || !LINKED_EVENT_TYPES.has(merged.type)) {
    return data
  }

  if (merged.holding || merged.research) {
    return data
  }

  throw new ValidationError({
    collection: 'events',
    errors: [
      {
        message: `An event of type "${merged.type}" belongs to something — link a holding or a research note.`,
        path: 'type',
      },
    ],
    req,
  })
}

const truncateToMidnightUtc: CollectionBeforeValidateHook<EventDoc> = ({ data }) => {
  if (data?.date === undefined || data.date === null) {
    return data
  }

  const parsed = new Date(data.date)

  if (Number.isNaN(parsed.getTime())) {
    return data
  }

  parsed.setUTCHours(0, 0, 0, 0)

  return { ...data, date: parsed.toISOString() }
}

export const Events: CollectionConfig = {
  slug: 'events',
  access: tenantAccess,
  admin: {
    defaultColumns: ['title', 'date', 'type', 'done', 'owner'],
    group: 'Planning',
    useAsTitle: 'title',
  },
  defaultSort: 'date',
  hooks: {
    afterChange: [addNextRepeat],
    beforeChange: [stampOwner],
    beforeValidate: [
      normaliseOwner,
      refuseStaleWrite,
      capDocuments('events'),
      truncateToMidnightUtc,
      requireSubject,
    ],
  },
  indexes: [REQUEST_ID_INDEX],
  fields: [
    requestIdField,
    tenantOwnerField(),
    {
      name: 'title',
      type: 'text',
      required: true,
    },
    {
      name: 'date',
      type: 'date',
      required: true,
      index: true,
      admin: {
        date: {
          pickerAppearance: 'dayOnly',
        },
        description:
          'A whole-day marker. The dayOnly picker sends local midnight, which is the day before for anywhere east of UTC — the value is truncated to midnight UTC on save so the month a reader sees is the month that was picked.',
      },
    },
    {
      name: 'type',
      type: 'select',
      required: true,
      options: toOptions(EVENT_TYPES, EVENT_TYPE_LABELS),
    },
    {
      name: 'holding',
      type: 'relationship',
      relationTo: 'holdings',
      filterOptions: ownedByRequester,
    },
    {
      name: 'research',
      type: 'relationship',
      relationTo: 'research',
      filterOptions: ownedByRequester,
    },
    {
      name: 'notes',
      type: 'textarea',
    },
    {
      name: 'done',
      type: 'checkbox',
      defaultValue: false,
    },
    {
      name: 'repeats',
      type: 'select',
      options: toOptions(EVENT_REPEATS, EVENT_REPEAT_LABELS),
      admin: {
        description: 'When the event is marked done, the next one is added.',
      },
    },
  ],
}
