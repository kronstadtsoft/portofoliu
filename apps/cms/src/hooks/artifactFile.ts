import type { CollectionBeforeChangeHook, CollectionBeforeOperationHook } from 'payload'

// The upload metadata Payload derives from the stored file. A PATCH that sends no new file must
// never move any of it: a `mimeType` of text/html or image/svg+xml would be served back as an
// active document, a zero or negative `filesize` would hide bytes from the storage quota, and
// a `filename` naming another tenant's object would make Payload stream that object from R2
// under this row's access check.
const PINNED_FILE_FIELDS = [
  'filename',
  'mimeType',
  'filesize',
  'width',
  'height',
  'prefix',
  '_objectKey',
  'originalFilename',
] as const

const ORIGINAL_NAME_LIMIT = 200

const EXTENSION = /\.([a-z0-9]{1,10})$/

const UNSAFE_NAME_CHARACTERS = /[\p{Cc}\p{Cf}"\\/:*?<>|]+/gu

const originalNameOf = (name: string): string => {
  const base = name.split(/[\\/]/).at(-1) ?? ''
  const cleaned = base.replaceAll(UNSAFE_NAME_CHARACTERS, '_').trim()
  if (cleaned.length <= ORIGINAL_NAME_LIMIT) {
    return cleaned === '' ? 'file' : cleaned
  }
  const extension = /\.[^.]{1,10}$/u.exec(cleaned)?.[0] ?? ''
  return `${cleaned.slice(0, ORIGINAL_NAME_LIMIT - extension.length)}${extension}`
}

const extensionOf = (name: string): string => {
  const match = EXTENSION.exec(name.toLowerCase())
  return match === null ? '' : `.${match[1]}`
}

// The stored object is named by a random key, not by the member: object names share one bucket
// across every tenant, and Payload renames a clashing upload, so a member-chosen name would tell
// one member whether another already stored a file under it. The name the member chose is kept
// beside the row, and every download offers the file under that name.
const randomiseObjectName: CollectionBeforeOperationHook = ({ args, operation, req }) => {
  const file = req.file
  if (file === undefined || (operation !== 'create' && operation !== 'update')) {
    return args
  }
  const originalFilename = originalNameOf(file.name)
  file.name = `${crypto.randomUUID()}${extensionOf(originalFilename)}`
  return { ...args, data: { ...args.data, originalFilename } }
}

const ATTACHMENT = 'attachment'

const DOWNLOAD_CSP = "default-src 'none'; sandbox; frame-ancestors 'none'"

const pinStoredFileMetadata: CollectionBeforeChangeHook = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update' || req.file !== undefined || originalDoc === undefined) {
    return data
  }
  const stored = originalDoc as Record<string, unknown>
  const pinned: Record<string, unknown> = { ...data }
  for (const field of PINNED_FILE_FIELDS) {
    if (field in stored) {
      pinned[field] = stored[field]
    } else {
      delete pinned[field]
    }
  }
  return pinned
}

const FILENAME_PARAMETER = /;\s*filename\*?=.*$/i

const attachmentDisposition = (current: string | null): string => {
  const parameters = current?.match(FILENAME_PARAMETER)?.[0]
  return parameters === undefined ? ATTACHMENT : `${ATTACHMENT}${parameters}`
}

// Every artifact is downloaded, never rendered: whatever a member uploaded, the browser gets a
// file to save, under a policy that would run nothing even if it were opened in place.
const artifactResponseHeaders = ({ headers }: { headers: Headers }): Headers => {
  const hardened = new Headers(headers)
  hardened.set('Content-Disposition', attachmentDisposition(headers.get('Content-Disposition')))
  hardened.set('X-Content-Type-Options', 'nosniff')
  hardened.set('Cache-Control', 'private, no-store')
  hardened.set('Content-Security-Policy', DOWNLOAD_CSP)
  return hardened
}

export {
  artifactResponseHeaders,
  DOWNLOAD_CSP,
  originalNameOf,
  PINNED_FILE_FIELDS,
  pinStoredFileMetadata,
  randomiseObjectName,
}
