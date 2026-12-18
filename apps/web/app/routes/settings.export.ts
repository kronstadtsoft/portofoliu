import { withinRateLimit } from '@portfolio/shared'
import { redirect } from 'react-router'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { todayIso } from '../lib/ledger-fields'
import { log } from '../lib/log.server'
import { memberTimeZone } from '../lib/member-settings.server'
import { requireActiveUser } from '../lib/session.server'
import type { ExportRefusal } from '../lib/settings-fields'
import type { Route } from './+types/settings.export'

const refused = (reason: ExportRefusal): Response => redirect(`/settings?export=${reason}`)

export function loader(): Response {
  return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } })
}

export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== 'POST') {
    return loader()
  }
  const { env } = context.get(cloudflareContext)
  const user = await requireActiveUser(env, request)
  const allowed = await withinRateLimit({
    binding: 'EXPORT_LIMITER',
    key: `export:${user.id}`,
    limiter: env.EXPORT_LIMITER,
    log,
  })
  if (!allowed) {
    throw refused('wait')
  }

  const cms = cmsReader(env, request)
  const [archive, timeZone] = await Promise.all([
    cms.fetch('/api/users/export'),
    memberTimeZone(context),
  ])
  if (!archive.ok || archive.body === null) {
    throw refused('failed')
  }

  const day = todayIso(timeZone)
  return new Response(archive.body, {
    headers: {
      'Cache-Control': 'private, no-store, max-age=0',
      'Content-Disposition': `attachment; filename="portofoliu-${day}.zip"`,
      'Content-Type': 'application/zip',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
