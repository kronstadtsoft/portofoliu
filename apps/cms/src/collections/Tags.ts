import { TAG_KIND_LABELS, TAG_KINDS } from '@portfolio/shared'
import type { CollectionBeforeChangeHook, CollectionConfig } from 'payload'
import { ValidationError } from 'payload'
import { tenantAccess } from '../access/tenant'
import { toOptions } from '../fields/options'
import {
  effectiveOwnerId,
  normaliseOwner,
  reachesEveryTenant,
  stampOwner,
  tenantOwnerField,
} from '../fields/owner'
import { capDocuments } from '../hooks/quota'
import type { Tag } from '../payload-types'

const HEX_COLOR = /^#[0-9a-f]{6}$/i

const rejectDuplicateNamePerOwner: CollectionBeforeChangeHook<Tag> = async ({
  data,
  originalDoc,
  req,
}) => {
  const name = data.name ?? originalDoc?.name
  const owner = effectiveOwnerId({ data, originalDoc, req })
  const self = originalDoc?.id

  if (typeof name !== 'string' || name.trim() === '' || owner === null) {
    return data
  }

  const { totalDocs } = await req.payload.count({
    collection: 'tags',
    overrideAccess: reachesEveryTenant(req),
    req,
    where: {
      and: [
        { name: { equals: name } },
        { owner: { equals: owner } },
        ...(typeof self === 'number' ? [{ id: { not_equals: self } }] : []),
      ],
    },
  })

  if (totalDocs > 0) {
    throw new ValidationError({
      collection: 'tags',
      errors: [{ message: `You already have a tag called "${name}".`, path: 'name' }],
      req,
    })
  }

  return data
}

export const Tags: CollectionConfig = {
  slug: 'tags',
  access: tenantAccess,
  admin: {
    defaultColumns: ['name', 'kind', 'owner'],
    group: 'Research',
    useAsTitle: 'name',
  },
  hooks: {
    beforeChange: [stampOwner, rejectDuplicateNamePerOwner],
    beforeValidate: [normaliseOwner, capDocuments('tags')],
  },
  fields: [
    tenantOwnerField(),
    {
      name: 'name',
      type: 'text',
      required: true,
      index: true,
      admin: {
        description: 'Unique within your own tags. Two accounts may use the same name.',
      },
    },
    {
      name: 'kind',
      type: 'select',
      defaultValue: 'idea-source',
      options: toOptions(TAG_KINDS, TAG_KIND_LABELS),
    },
    {
      name: 'color',
      type: 'text',
      validate: (value: null | string | undefined) =>
        value === null || value === undefined || value === '' || HEX_COLOR.test(value)
          ? true
          : 'Use a six-digit hex colour with a leading #, e.g. #3b82f6.',
      admin: {
        description: 'Optional hex colour, e.g. #3b82f6.',
      },
    },
  ],
}

export { rejectDuplicateNamePerOwner }
