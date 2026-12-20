import {
  asArray,
  asNonEmptyString,
  asRecord,
  BACKUP_ORIGIN,
  describeError,
  parseJson,
} from '@portfolio/shared'
import { log, SERVICE_NAME } from './log'

const MS_PER_SECOND = 1000

const MINUTE_MS = 60 * MS_PER_SECOND

const HOUR_MS = 60 * MINUTE_MS

const JOB_NAMES = ['refresh', 'backup', 'housekeeping', 'report'] as const

type JobName = (typeof JOB_NAMES)[number]

const ADVISORY_JOBS: ReadonlySet<JobName> = new Set(['report'])

// First-deploy bootstrap grace: a missing housekeeping heartbeat before the first 03:07 UTC run
// stays visible as `unknown` in `jobs` without failing `/watchdog`, while any stale housekeeping
// heartbeat past 26h still fails `/watchdog` with HTTP 503.
const BOOTSTRAP_GRACE_JOBS: ReadonlySet<JobName> = new Set(['housekeeping'])

const STALE_AFTER_MS: Record<JobName, number> = {
  refresh: 45 * MINUTE_MS,
  backup: 26 * HOUR_MS,
  housekeeping: 26 * HOUR_MS,
  report: 8 * 24 * HOUR_MS,
}

type WatchdogStatus = 'ok' | 'stale' | 'unknown'

const SEVERITY: Record<WatchdogStatus, number> = { ok: 0, unknown: 1, stale: 2 }

interface JobWatchdog {
  readonly job: JobName
  readonly status: WatchdogStatus
  readonly lastRunAt: string | null
  readonly ageSeconds: number | null
  readonly staleAfterSeconds: number
}

interface Watchdog {
  readonly service: string
  readonly status: WatchdogStatus
  readonly jobs: readonly JobWatchdog[]
}

const heartbeatKey = (job: JobName): string => `state/last-run/${job}.json`

const recordHeartbeat = async (bucket: R2Bucket, job: JobName, at: Date): Promise<void> => {
  await bucket.put(heartbeatKey(job), JSON.stringify({ at: at.toISOString() }), {
    httpMetadata: { contentType: 'application/json' },
  })
}

const beat = async (env: Env, job: JobName): Promise<void> => {
  try {
    await recordHeartbeat(env.OPS, job, new Date())
  } catch (error) {
    log('error', 'could not record the heartbeat', { job, error: describeError(error) })
  }
}

const readHeartbeat = async (bucket: R2Bucket, job: JobName): Promise<string | null> => {
  const object = await bucket.get(heartbeatKey(job))

  if (object === null) {
    return null
  }

  return asNonEmptyString(asRecord(parseJson(await object.text()))?.['at']) ?? null
}

const freshness = (ageMs: number, budgetMs: number): WatchdogStatus =>
  ageMs > budgetMs ? 'stale' : 'ok'

const judgeJob = (job: JobName, lastRunAt: string | null, now: Date): JobWatchdog => {
  const at = lastRunAt === null ? Number.NaN : Date.parse(lastRunAt)
  const ageMs = now.getTime() - at
  const readable = !Number.isNaN(ageMs)
  const budgetMs = STALE_AFTER_MS[job]

  return {
    job,
    status: readable ? freshness(ageMs, budgetMs) : 'unknown',
    lastRunAt: readable ? lastRunAt : null,
    ageSeconds: readable ? Math.round(ageMs / MS_PER_SECOND) : null,
    staleAfterSeconds: budgetMs / MS_PER_SECOND,
  }
}

const effectiveStatus = (job: JobWatchdog): WatchdogStatus =>
  BOOTSTRAP_GRACE_JOBS.has(job.job) && job.status === 'unknown' ? 'ok' : job.status

const worstOf = (jobs: readonly JobWatchdog[]): WatchdogStatus =>
  jobs.reduce<WatchdogStatus>((worst, job) => {
    const status = effectiveStatus(job)

    return SEVERITY[status] > SEVERITY[worst] ? status : worst
  }, 'ok')

const judge = (beats: ReadonlyMap<JobName, string | null>, now: Date): Watchdog => {
  const jobs = JOB_NAMES.map((job) => judgeJob(job, beats.get(job) ?? null, now))

  return {
    service: SERVICE_NAME,
    status: worstOf(jobs.filter((job) => !ADVISORY_JOBS.has(job.job))),
    jobs,
  }
}

const readBackupBeat = async (backup: Fetcher | undefined): Promise<string | null> => {
  if (backup === undefined) {
    return null
  }

  try {
    const response = await backup.fetch(`${BACKUP_ORIGIN}/watchdog`)
    const payload = asRecord(parseJson(await response.text()))
    const jobs = asArray(payload?.['jobs'])
    const backupJob = jobs?.find((entry) => asRecord(entry)?.['job'] === 'backup')

    return asNonEmptyString(asRecord(backupJob)?.['lastRunAt']) ?? null
  } catch (error) {
    log('warn', 'could not read the backup watchdog heartbeat', { error: describeError(error) })

    return null
  }
}

const readWatchdog = async (ops: R2Bucket, now: Date, backup?: Fetcher): Promise<Watchdog> => {
  const [refresh, backupBeat, housekeeping, report] = await Promise.all([
    readHeartbeat(ops, 'refresh'),
    readBackupBeat(backup),
    readHeartbeat(ops, 'housekeeping'),
    readHeartbeat(ops, 'report'),
  ])

  return judge(
    new Map<JobName, string | null>([
      ['refresh', refresh],
      ['backup', backupBeat],
      ['housekeeping', housekeeping],
      ['report', report],
    ]),
    now,
  )
}

export type { JobName, JobWatchdog, Watchdog, WatchdogStatus }
export {
  beat,
  heartbeatKey,
  JOB_NAMES,
  judge,
  judgeJob,
  readWatchdog,
  recordHeartbeat,
  STALE_AFTER_MS,
}
