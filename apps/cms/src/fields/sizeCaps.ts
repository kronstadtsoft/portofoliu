import {
  APIError,
  type CollectionBeforeValidateHook,
  type JSONField,
  type RichTextField,
} from 'payload'
import { json, richText } from 'payload/shared'

// One document must not be able to bloat D1: a rich-text body, a JSON blob or a whole document is
// capped at what it costs serialised, which is what the row stores.
const MAX_RICH_TEXT_BYTES = 64 * 1024

const MAX_JSON_BYTES = 64 * 1024

// Member quota allows 300 open holdings (~135 KiB serialised breakdown), so snapshots.breakdown
// gets a dedicated ceiling while every other JSON field stays at MAX_JSON_BYTES (64 KiB).
const MAX_SNAPSHOT_BREAKDOWN_BYTES = 256 * 1024

const MAX_DOCUMENT_BYTES = 256 * 1024

const MAX_ARRAY_TEXT_LENGTH = 4000

const MAX_SHORT_TEXT_LENGTH = 200

const KIBIBYTE = 1024

const PAYLOAD_TOO_LARGE = 400

const encoder = new TextEncoder()

const serializedBytes = (value: unknown): number => {
  if (value === null || value === undefined) {
    return 0
  }
  try {
    return encoder.encode(JSON.stringify(value)).length
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

const tooLarge = (what: string, limit: number): string =>
  `This ${what} is too long to save: it may take up at most ${limit / KIBIBYTE} KB. ` +
  'Split it into several documents or trim it.'

type RichTextValidate = NonNullable<RichTextField['validate']>

type JsonValidate = NonNullable<JSONField['validate']>

const maxRichTextBytes =
  (limit: number = MAX_RICH_TEXT_BYTES): RichTextValidate =>
  (value, options) =>
    serializedBytes(value) > limit ? tooLarge('text', limit) : richText(value, options)

const maxJsonBytes =
  (limit: number = MAX_JSON_BYTES): JsonValidate =>
  (value, options) =>
    serializedBytes(value) > limit ? tooLarge('breakdown', limit) : json(value, options)

const capDocumentBytes =
  (limit: number = MAX_DOCUMENT_BYTES): CollectionBeforeValidateHook =>
  ({ data }) => {
    if (data !== undefined && serializedBytes(data) > limit) {
      throw new APIError(tooLarge('document', limit), PAYLOAD_TOO_LARGE)
    }
    return data
  }

export {
  capDocumentBytes,
  MAX_ARRAY_TEXT_LENGTH,
  MAX_DOCUMENT_BYTES,
  MAX_JSON_BYTES,
  MAX_RICH_TEXT_BYTES,
  MAX_SHORT_TEXT_LENGTH,
  MAX_SNAPSHOT_BREAKDOWN_BYTES,
  maxJsonBytes,
  maxRichTextBytes,
  serializedBytes,
}
