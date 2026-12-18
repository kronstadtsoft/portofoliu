import type { CollectionBeforeChangeHook, CollectionBeforeOperationHook } from 'payload'
import { describe, expect, it } from 'vitest'
import { Artifacts } from '../src/collections/Artifacts'
import {
  artifactResponseHeaders,
  DOWNLOAD_CSP,
  originalNameOf,
  pinStoredFileMetadata,
  randomiseObjectName,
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

describe('randomiseObjectName', () => {
  type OperationArgs = Parameters<CollectionBeforeOperationHook>[0]
  const RANDOM_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/

  const upload = (name: string, operation: 'create' | 'update' = 'create') => {
    const file = { name, mimetype: 'application/pdf', size: 10, data: new Uint8Array() }
    const args = { data: { type: 'other', originalFilename: 'forged.pdf' }, req: { file } }
    const result = randomiseObjectName({
      args,
      operation,
      req: args.req,
    } as unknown as OperationArgs) as { data: Record<string, unknown> }
    return { file, data: result.data }
  }

  it('stores the object under a random name and keeps the member name beside it', () => {
    const { file, data } = upload('Annual Report 2025.PDF')
    expect(file.name).toMatch(RANDOM_NAME)
    expect(data['originalFilename']).toBe('Annual Report 2025.PDF')
    expect(data['type']).toBe('other')
  })

  it('names two uploads of the same file differently', () => {
    expect(upload('a.pdf').file.name).not.toBe(upload('a.pdf').file.name)
  })

  it('renames a replacement file on update too', () => {
    const { file, data } = upload('new.pdf', 'update')
    expect(file.name).toMatch(RANDOM_NAME)
    expect(data['originalFilename']).toBe('new.pdf')
  })

  it('leaves an update without a file alone, so the stored name stays pinned', () => {
    const args = { data: { notes: 'x' }, req: {} }
    expect(
      randomiseObjectName({ args, operation: 'update', req: args.req } as unknown as OperationArgs),
    ).toEqual(args)
    expect(patch({ originalFilename: 'forged.pdf' })['originalFilename']).toBeUndefined()
    expect(
      pinStoredFileMetadata({
        data: { originalFilename: 'forged.pdf' },
        operation: 'update',
        originalDoc: { ...stored, originalFilename: 'statement.pdf' },
        req: { file: undefined },
      } as unknown as HookArgs),
    ).toMatchObject({ originalFilename: 'statement.pdf' })
  })
})

describe('originalNameOf', () => {
  it.each([
    ['report.pdf', 'report.pdf'],
    ['C:\\Users\\me\\report.pdf', 'report.pdf'],
    ['../../etc/passwd', 'passwd'],
    ['a"b<c>.pdf', 'a_b_c_.pdf'],
    [`tab${String.fromCodePoint(9)}name.pdf`, 'tab_name.pdf'],
    [`rtl${String.fromCodePoint(0x20_2e)}fdp.exe`, 'rtl_fdp.exe'],
    [`${'a'.repeat(400)}.pdf`, `${'a'.repeat(196)}.pdf`],
    ['   ', 'file'],
    ['', 'file'],
  ])('reads %j as %j', (raw, expected) => {
    expect(originalNameOf(raw)).toBe(expected)
  })

  it('caps a very long name', () => {
    expect(originalNameOf(`${'a'.repeat(500)}.pdf`)).toHaveLength(200)
  })
})
