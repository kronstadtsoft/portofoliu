import { describeError, versionResponse } from '@portfolio/shared'
import { backupDatabase, listBackups } from './backup'
import { readWatchdog } from './heartbeat'
import { keepHouse } from './housekeeping'
import { CRON_JOBS } from './jobs'
import { log, SERVICE_NAME } from './log'
import { type LastRun, lastRunDetail, refreshOnce } from './refresh'
import { readLatestReport, runWeeklyReport } from './weeklyReport'

const REFRESH_TOKEN_HEADER = 'x-refresh-token'

const ADMIN_TOKEN_HEADER = 'x-admin-token'

const WATCHDOG_TTL_SECONDS = 60

const MULTI_STATUS = 207

const UNAUTHORIZED = 401

const METHOD_NOT_ALLOWED = 405

const NOT_FOUND = 404

const BAD_GATEWAY = 502

const SERVICE_UNAVAILABLE = 503

interface HealthResponse {
  readonly service: string
  readonly status: 'ok'
  readonly time: string
}

interface HealthDetail extends HealthResponse, LastRun {}

const digestOf = async (value: string): Promise<ArrayBuffer> =>
  crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))

const tokenAccepted = async (presented: string, expected: string | undefined): Promise<boolean> => {
  if (expected === undefined || expected === '') {
    return false
  }

  const [left, right] = await Promise.all([digestOf(presented), digestOf(expected)])

  return crypto.subtle.timingSafeEqual(left, right)
}

const refreshAuthorized = async (request: Request, env: Env): Promise<boolean> =>
  tokenAccepted(request.headers.get(REFRESH_TOKEN_HEADER) ?? '', env.REFRESH_TOKEN)

const adminAuthorized = async (request: Request, env: Env): Promise<boolean> =>
  tokenAccepted(request.headers.get(ADMIN_TOKEN_HEADER) ?? '', env.ADMIN_TOKEN)

const unauthorized = (): Response =>
  Response.json({ service: SERVICE_NAME, error: 'unauthorized' }, { status: UNAUTHORIZED })

const handleRefresh = async (
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> => {
  if (request.method !== 'POST') {
    return Response.json(
      { service: SERVICE_NAME, error: 'method_not_allowed' },
      { status: METHOD_NOT_ALLOWED, headers: { allow: 'POST' } },
    )
  }

  if (!(await refreshAuthorized(request, env))) {
    return unauthorized()
  }

  const run = refreshOnce(env, 'manual')

  // A caller that stops waiting (the web worker's own waitUntil ends) must not cancel the run.
  ctx.waitUntil(run.catch(() => undefined))

  try {
    const summary = await run

    return Response.json(summary, { status: summary.errors.length > 0 ? MULTI_STATUS : 200 })
  } catch (error) {
    return Response.json(
      { service: SERVICE_NAME, error: 'refresh_failed', message: describeError(error) },
      { status: BAD_GATEWAY },
    )
  }
}

const handleHealth = async (request: Request, env: Env): Promise<Response> => {
  const body: HealthResponse = {
    service: SERVICE_NAME,
    status: 'ok',
    time: new Date().toISOString(),
  }

  if (!(await adminAuthorized(request, env))) {
    return Response.json(body)
  }

  const detail: HealthDetail = { ...body, ...lastRunDetail() }

  return Response.json(detail)
}

const watchdogResponse = async (env: Env): Promise<Response> => {
  const verdict = await readWatchdog(env.BACKUPS, new Date())

  return Response.json(verdict, {
    status: verdict.status === 'ok' ? 200 : SERVICE_UNAVAILABLE,
    headers: { 'cache-control': `public, max-age=${WATCHDOG_TTL_SECONDS}` },
  })
}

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

  const response = await watchdogResponse(env)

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

const handleReport = async (request: Request, env: Env): Promise<Response> => {
  if (!(await adminAuthorized(request, env))) {
    return unauthorized()
  }

  if (request.method === 'GET') {
    const latest = await readLatestReport(env.BACKUPS)

    return latest === null
      ? Response.json({ service: SERVICE_NAME, error: 'no_report' }, { status: NOT_FOUND })
      : new Response(latest, { headers: { 'content-type': 'application/json' } })
  }

  if (request.method !== 'POST') {
    return Response.json(
      { service: SERVICE_NAME, error: 'method_not_allowed' },
      { status: METHOD_NOT_ALLOWED, headers: { allow: 'GET, POST' } },
    )
  }

  try {
    return Response.json(await runWeeklyReport(env, 'manual'))
  } catch (error) {
    return Response.json(
      { service: SERVICE_NAME, error: 'report_failed', message: describeError(error) },
      { status: BAD_GATEWAY },
    )
  }
}

const handleHousekeeping = async (request: Request, env: Env): Promise<Response> => {
  if (request.method !== 'POST') {
    return Response.json(
      { service: SERVICE_NAME, error: 'method_not_allowed' },
      { status: METHOD_NOT_ALLOWED, headers: { allow: 'POST' } },
    )
  }

  if (!(await adminAuthorized(request, env))) {
    return unauthorized()
  }

  return Response.json({ service: SERVICE_NAME, chores: await keepHouse(env) })
}

export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url)

    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      return handleHealth(request, env)
    }

    if (request.method === 'GET' && url.pathname === '/version') {
      return versionResponse(env.DEPLOYED_COMMIT)
    }

    if (request.method === 'GET' && url.pathname === '/watchdog') {
      return handleWatchdog(request, env)
    }

    if (url.pathname === '/refresh') {
      return handleRefresh(request, env, ctx)
    }

    if (url.pathname === '/backup') {
      return handleBackup(request, env)
    }

    if (url.pathname === '/report') {
      return handleReport(request, env)
    }

    if (url.pathname === '/housekeeping') {
      return handleHousekeeping(request, env)
    }

    return Response.json(
      { service: SERVICE_NAME, error: 'not_found', path: url.pathname },
      { status: NOT_FOUND },
    )
  },

  scheduled(controller, env, ctx) {
    const job = CRON_JOBS[controller.cron]
    const scheduledTime = new Date(controller.scheduledTime).toISOString()

    if (job === undefined) {
      log('error', 'no job is registered for this cron', { cron: controller.cron, scheduledTime })

      return
    }

    log('info', 'scheduled tick', { cron: controller.cron, job: job.name, scheduledTime })
    ctx.waitUntil(job.run(env))
  },
} satisfies ExportedHandler<Env>
