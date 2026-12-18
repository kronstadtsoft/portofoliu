import {
  describeError,
  secretAccepted,
  versionResponse,
  withStrictTransport,
} from '@portfolio/shared'
import { reportBackupFailure, reportBackupSuccess } from './alerts'
import { backupDatabase, listBackups } from './backup'
import { beatBackup, readBackupWatchdog } from './heartbeat'
import { log, SERVICE_NAME } from './log'

const ADMIN_TOKEN_HEADER = 'x-admin-token'

const BACKUP_CRON = '12 3 * * *'

const WATCHDOG_TTL_SECONDS = 60

const UNAUTHORIZED = 401

const METHOD_NOT_ALLOWED = 405

const NOT_FOUND = 404

const BAD_GATEWAY = 502

const SERVICE_UNAVAILABLE = 503

const adminAuthorized = (request: Request, env: Env): Promise<boolean> =>
  secretAccepted(request.headers.get(ADMIN_TOKEN_HEADER) ?? '', env.ADMIN_TOKEN)

const unauthorized = (): Response =>
  Response.json({ service: SERVICE_NAME, error: 'unauthorized' }, { status: UNAUTHORIZED })

const handleHealth = (): Response =>
  Response.json({
    service: SERVICE_NAME,
    status: 'ok',
    time: new Date().toISOString(),
  })

const watchdogCacheKey = (request: Request): Request =>
  new Request(new URL('/watchdog', request.url))

const rememberWatchdog = async (cacheKey: Request, response: Response): Promise<void> => {
  try {
    await caches.default.put(cacheKey, response.clone())
  } catch (error) {
    log('warn', 'the watchdog answer could not be cached', { error: describeError(error) })
  }
}

const handleWatchdog = async (request: Request, env: Env): Promise<Response> => {
  const cacheKey = watchdogCacheKey(request)
  const cached = await caches.default.match(cacheKey)

  if (cached !== undefined) {
    return cached
  }

  const verdict = await readBackupWatchdog(env.BACKUPS, new Date())
  const response = Response.json(verdict, {
    status: verdict.status === 'ok' ? 200 : SERVICE_UNAVAILABLE,
    headers: { 'cache-control': `public, max-age=${WATCHDOG_TTL_SECONDS}` },
  })

  await rememberWatchdog(cacheKey, response)

  return response
}

const handleBackup = async (request: Request, env: Env): Promise<Response> => {
  if (!(await adminAuthorized(request, env))) {
    return unauthorized()
  }

  if (request.method === 'GET') {
    return Response.json({ service: SERVICE_NAME, backups: await listBackups(env.BACKUPS) })
  }

  if (request.method !== 'POST') {
    return Response.json(
      { service: SERVICE_NAME, error: 'method_not_allowed' },
      { status: METHOD_NOT_ALLOWED, headers: { allow: 'GET, POST' } },
    )
  }

  try {
    const summary = await backupDatabase(env)

    log('info', 'backup finished', { summary })

    return Response.json(summary)
  } catch (error) {
    const message = describeError(error)

    log('error', 'backup failed', { trigger: 'manual', error: message })

    return Response.json(
      { service: SERVICE_NAME, error: 'backup_failed', message },
      { status: BAD_GATEWAY },
    )
  }
}

const runScheduledBackup = async (env: Env): Promise<void> => {
  try {
    const summary = await backupDatabase(env)

    log('info', 'backup finished', { summary })
    await beatBackup(env)
    await reportBackupSuccess(env, summary)
  } catch (error) {
    const message = describeError(error)

    log('error', 'backup failed', { trigger: 'cron', error: message })
    await reportBackupFailure(env, message)

    throw error
  }
}

export { BACKUP_CRON }

const answer = (request: Request, env: Env): Promise<Response> | Response => {
  const url = new URL(request.url)

  if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
    return handleHealth()
  }

  if (request.method === 'GET' && url.pathname === '/version') {
    return versionResponse(env.DEPLOYED_COMMIT)
  }

  if (request.method === 'GET' && url.pathname === '/watchdog') {
    return handleWatchdog(request, env)
  }

  if (url.pathname === '/backup') {
    return handleBackup(request, env)
  }

  return Response.json(
    { service: SERVICE_NAME, error: 'not_found', path: url.pathname },
    { status: NOT_FOUND },
  )
}

export default {
  async fetch(request, env) {
    return withStrictTransport(await answer(request, env))
  },

  scheduled(controller, env, ctx) {
    const scheduledTime = new Date(controller.scheduledTime).toISOString()

    if (controller.cron !== BACKUP_CRON) {
      log('error', 'no job is registered for this cron', { cron: controller.cron, scheduledTime })

      return
    }

    log('info', 'scheduled tick', { cron: controller.cron, job: 'backup', scheduledTime })
    ctx.waitUntil(runScheduledBackup(env))
  },
} satisfies ExportedHandler<Env>
