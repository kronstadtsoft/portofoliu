import { ARTIFACT_TYPE_LABELS, ARTIFACT_TYPES } from '@portfolio/shared'
import type { CollectionConfig } from 'payload'
import { tenantAccess } from '../access/tenant'
import { toOptions } from '../fields/options'
import { normaliseOwner, ownedByRequester, stampOwner, tenantOwnerField } from '../fields/owner'
import {
  artifactResponseHeaders,
  pinStoredFileMetadata,
  randomiseObjectName,
} from '../hooks/artifactFile'
import { capDocuments, capUploadedBytes } from '../hooks/quota'

export const Artifacts: CollectionConfig = {
  slug: 'artifacts',
  access: tenantAccess,
  admin: {
    defaultColumns: ['originalFilename', 'type', 'research', 'year', 'owner'],
    group: 'Research',
    useAsTitle: 'originalFilename',
  },
  hooks: {
    beforeOperation: [randomiseObjectName],
    beforeChange: [stampOwner, pinStoredFileMetadata, capUploadedBytes],
    beforeValidate: [normaliseOwner, capDocuments('artifacts')],
  },
  upload: {
    crop: false,
    focalPoint: false,
    modifyResponseHeaders: artifactResponseHeaders,
    mimeTypes: [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
      'text/csv',
      'text/plain',
      'image/png',
      'image/jpeg',
    ],
  },
  fields: [
    tenantOwnerField(),
    {
      name: 'originalFilename',
      type: 'text',
      admin: {
        readOnly: true,
        description: 'The name the file had when it was uploaded. It is offered on download.',
      },
    },
    {
      name: 'type',
      type: 'select',
      required: true,
      options: toOptions(ARTIFACT_TYPES, ARTIFACT_TYPE_LABELS),
    },
    {
      name: 'research',
      type: 'relationship',
      relationTo: 'research',
      filterOptions: ownedByRequester,
      admin: {
        description: 'The note this document backs up. Leave empty for unfiled material.',
      },
    },
    {
      name: 'year',
      type: 'number',
      min: 1900,
      max: 2200,
      admin: {
        description: 'Fiscal year the document covers, where that makes sense.',
      },
    },
    {
      name: 'notes',
      type: 'textarea',
    },
  ],
}
