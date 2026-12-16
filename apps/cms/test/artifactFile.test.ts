import type { CollectionBeforeChangeHook } from 'payload'
import { describe, expect, it } from 'vitest'
import { Artifacts } from '../src/collections/Artifacts'
import {
  artifactResponseHeaders,
  DOWNLOAD_CSP,
  pinStoredFileMetadata,
} from '../src/hooks/artifactFile'
import { capUploadedBytes } from '../src/hooks/quota'

type HookArgs = Parameters<CollectionBeforeChangeHook>[0]

const stored = {
  id: 10,
  owner: 2,
  filename: 'bob-statement.pdf',
  mimeType: 'application/pdf',
  filesize: 4096,
  width: null,
  height: null,
}

const patch = (data: Record<string, unknown>, file?: unknown) =>
  pinStoredFileMetadata({
    data,
    operation: 'update',
    originalDoc: stored,
    req: { context: {}, file, user: { id: 2, role: 'member', status: 'active' } },
  } as unknown as HookArgs) as Record<string, unknown>

describe('the artifact upload whitelist', () => {
  const upload = Artifacts.upload as { mimeTypes?: readonly string[] }

  it('accepts no type a browser would render as an active document', () => {
    expect(upload.mimeTypes).not.toContain('text/html')
    expect(upload.mimeTypes).not.toContain('image/svg+xml')
    expect(
      upload.mimeTypes?.some((type) => type.includes('xml') && !type.includes('openxml')),
    ).toBe(false)
  })
})

describe('pinStoredFileMetadata', () => {
  it('restores mimeType and filesize when a PATCH sends no new file', () => {
    const pinned = patch({ mimeType: 'text/html', filesize: 0, notes: 'fine' })

    expect(pinned).toMatchObject({ mimeType: 'application/pdf', filesize: 4096, notes: 'fine' })
  })

  it('refuses to point the row at another tenants stored object', () => {
    expect(patch({ filename: 'carol-statement.pdf' })['filename']).toBe('bob-statement.pdf')
  })

  it('blocks svg and negative sizes the same way', () => {
    expect(patch({ mimeType: 'image/svg+xml', filesize: -1_000_000 })).toMatchObject({
      mimeType: 'application/pdf',
      filesize: 4096,
    })
  })

  it('lets a real replacement file carry its own metadata', () => {
    const pinned = patch({ mimeType: 'image/png', filesize: 10 }, { size: 10 })

    expect(pinned).toMatchObject({ mimeType: 'image/png', filesize: 10 })
  })

  it('leaves a create alone', () => {
    const data = { mimeType: 'application/pdf', filesize: 1 }
    const result = pinStoredFileMetadata({
      data,
      operation: 'create',
      req: { context: {}, file: { size: 1 } },
    } as unknown as HookArgs)

    expect(result).toBe(data)
  })

  it('runs before the storage quota, so the quota never sees a forged size', () => {
    const hooks = Artifacts.hooks?.beforeChange ?? []

    expect(hooks.indexOf(pinStoredFileMetadata)).toBeGreaterThan(-1)
    expect(hooks.indexOf(pinStoredFileMetadata)).toBeLessThan(hooks.indexOf(capUploadedBytes))
  })
})

describe('artifactResponseHeaders', () => {
  it('is wired into the upload config', () => {
    expect((Artifacts.upload as { modifyResponseHeaders?: unknown }).modifyResponseHeaders).toBe(
      artifactResponseHeaders,
    )
  })

  it('forces a download under a policy that runs nothing', () => {
    const headers = artifactResponseHeaders({
      headers: new Headers({ 'Content-Type': 'text/plain' }),
    })

    expect(headers.get('Content-Disposition')).toBe('attachment')
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(headers.get('Cache-Control')).toBe('private, no-store')
    expect(headers.get('Content-Security-Policy')).toBe(DOWNLOAD_CSP)
    expect(DOWNLOAD_CSP).toContain('sandbox')
    expect(DOWNLOAD_CSP).toContain("default-src 'none'")
    expect(headers.get('Content-Type')).toBe('text/plain')
  })

  it('turns an inline disposition into an attachment and keeps the filename', () => {
    const headers = artifactResponseHeaders({
      headers: new Headers({ 'Content-Disposition': 'inline; filename="report.pdf"' }),
    })

    expect(headers.get('Content-Disposition')).toBe('attachment; filename="report.pdf"')
  })

  it('overrides a cache header R2 metadata carried', () => {
    const headers = artifactResponseHeaders({
      headers: new Headers({ 'Cache-Control': 'public, max-age=31536000' }),
    })

    expect(headers.get('Cache-Control')).toBe('private, no-store')
  })
})
