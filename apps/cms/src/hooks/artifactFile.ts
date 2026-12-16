import type { CollectionBeforeChangeHook } from 'payload'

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
] as const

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

export { artifactResponseHeaders, DOWNLOAD_CSP, PINNED_FILE_FIELDS, pinStoredFileMetadata }
