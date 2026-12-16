import { asNonEmptyString, asRecord, describeError, parseJson } from '@portfolio/shared'
import { log, SERVICE_NAME } from './log'

const MS_PER_SECOND = 1000

const HOUR_MS = 60 * 60 * MS_PER_SECOND

const BACKUP_STALE_AFTER_MS = 26 * HOUR_MS

const HEARTBEAT_KEY = 'state/last-run/backup.json'

type WatchdogStatus = 'ok' | 'stale' | 'unknown'

interface BackupWatchdogJob {
  readonly job: 'backup'
  readonly status: WatchdogStatus
  readonly lastRunAt: string | null
  readonly ageSeconds: number | null
  readonly staleAfterSeconds: number
}

interface BackupWatchdog {
  readonly service: string
  readonly status: WatchdogStatus
  readonly jobs: readonly [BackupWatchdogJob]
}

const recordBackupHeartbeat = async (bucket: R2Bucket, at: Date): Promise<void> => {
  await bucket.put(HEARTBEAT_KEY, JSON.stringify({ at: at.toISOString() }), {
    httpMetadata: { contentType: 'application/json' },
  })
}

const beatBackup = async (env: Env): Promise<void> => {
  try {
    await recordBackupHeartbeat(env.BACKUPS, new Date())
  } catch (error) {
    log('error', 'could not record the backup heartbeat', { error: describeError(error) })
  }
}

const readBackupHeartbeat = async (bucket: R2Bucket): Promise<string | null> => {
  const object = await bucket.get(HEARTBEAT_KEY)

  if (object === null) {
    return null
  }

  return asNonEmptyString(asRecord(parseJson(await object.text()))?.['at']) ?? null
}

const freshness = (ageMs: number): WatchdogStatus =>
  ageMs > BACKUP_STALE_AFTER_MS ? 'stale' : 'ok'

const judgeBackup = (lastRunAt: string | null, now: Date): BackupWatchdog => {
  const at = lastRunAt === null ? Number.NaN : Date.parse(lastRunAt)
  const ageMs = now.getTime() - at
  const readable = !Number.isNaN(ageMs)
  const status: WatchdogStatus = readable ? freshness(ageMs) : 'unknown'

  return {
    service: SERVICE_NAME,
    status,
    jobs: [
      {
        job: 'backup',
        status,
        lastRunAt: readable ? lastRunAt : null,
        ageSeconds: readable ? Math.round(ageMs / MS_PER_SECOND) : null,
        staleAfterSeconds: BACKUP_STALE_AFTER_MS / MS_PER_SECOND,
      },
    ],
  }
}

const readBackupWatchdog = async (bucket: R2Bucket, now: Date): Promise<BackupWatchdog> =>
  judgeBackup(await readBackupHeartbeat(bucket), now)

export type { BackupWatchdog, BackupWatchdogJob, WatchdogStatus }
export {
  BACKUP_STALE_AFTER_MS,
  beatBackup,
  HEARTBEAT_KEY,
  judgeBackup,
  readBackupHeartbeat,
  readBackupWatchdog,
  recordBackupHeartbeat,
}
