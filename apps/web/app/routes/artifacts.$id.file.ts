import { cmsOrigin } from '../lib/cms.server'
import { asRecord, asText } from '../lib/cms-json'
import { cmsReader, readRefused } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { artifactName } from '../lib/research-detail'
import type { Route } from './+types/artifacts.$id.file'

const ID_PATTERN = /^[1-9]\d*$/

const INLINE_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/plain',
  'text/csv',
])

const OK = 200

const FORBIDDEN = 403

function notFound(): Response {
  return new Response('Not found', { status: 404 })
}

function filePath(doc: Record<string, unknown>, origin: string): string | null {
  const url = asText(doc['url'])
  if (url !== null) {
    if (url.startsWith('/')) {
      return url
    }
    try {
      const parsed = new URL(url)
      return parsed.origin === origin ? `${parsed.pathname}${parsed.search}` : null
    } catch {
      return null
    }
  }
  const filename = asText(doc['filename'])
  return filename === null ? null : `/api/artifacts/file/${encodeURIComponent(filename)}`
}

function contentDisposition(filename: string, download: boolean): string {
  const ascii = filename.replaceAll(/[^\x20-\x7E]/g, '_').replaceAll(/["\\]/g, '_')
  const kind = download ? 'attachment' : 'inline'
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const { id } = params
  if (!ID_PATTERN.test(id)) {
    throw notFound()
  }
  const doc = asRecord(await cms.readMaybe(`/api/artifacts/${id}?depth=0`))
  if (doc === null) {
    throw notFound()
  }
  const path = filePath(doc, cmsOrigin(env))
  if (path === null) {
    throw notFound()
  }
  const fileResponse = await cms.fetch(path)
  if (fileResponse.status === FORBIDDEN) {
    throw readRefused()
  }
  if (!fileResponse.ok || fileResponse.body === null) {
    throw notFound()
  }

  const type = asText(doc['mimeType']) ?? fileResponse.headers.get('Content-Type')
  const mime = type?.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  const download = new URL(request.url).searchParams.has('download') || !INLINE_TYPES.has(mime)
  const filename = artifactName(doc, id)
  const out = new Headers()
  out.set('Content-Type', download ? 'application/octet-stream' : mime)
  const length = fileResponse.headers.get('Content-Length')
  if (length !== null) {
    out.set('Content-Length', length)
  }
  out.set('Content-Disposition', contentDisposition(filename, download))
  out.set('Cache-Control', 'private, no-store')
  out.set('X-Content-Type-Options', 'nosniff')
  out.set('Content-Security-Policy', "default-src 'none'; sandbox")
  out.set('Referrer-Policy', 'no-referrer')
  return new Response(fileResponse.body, { status: OK, headers: out })
}
