import { describeError } from '@portfolio/shared'
import { reportBackupFailure, reportBackupSuccess, reportRunFailure, reviewRun } from './alerts'
import { backupDatabase } from './backup'
import { beat, type JobName } from './heartbeat'
import { keepHouse } from './housekeeping'
import { log } from './log'
import { refreshOnce } from './refresh'
import { logRunFailure, type RunSummary } from './run'
import { runWeeklyReport } from './weeklyReport'

interface CronJob {
  readonly name: JobName
  readonly run: (env: Env) => Promise<void>
}

const failScheduled = async (env: Env, error: unknown): Promise<never> => {
  const message = describeError(error)

  try {
    await logRunFailure(env, 'cron', message)
  } catch (logError) {
    log('error', 'could not record the aborted run', { error: describeError(logError) })
  }

  await reportRunFailure(env, message)

  throw error
}

const refreshTick = async (env: Env): Promise<void> => {
  let summary: RunSummary

  try {
    summary = await refreshOnce(env, 'cron')
  } catch (error) {
    return failScheduled(env, error)
  }

  await beat(env, 'refresh')
  await reviewRun(env, summary)
}

const backupTick = async (env: Env): Promise<void> => {
  await keepHouse(env)

  try {
    const summary = await backupDatabase(env)

    log('info', 'backup finished', { summary })
    await beat(env, 'backup')
    await reportBackupSuccess(env, summary)
  } catch (error) {
    const message = describeError(error)

    log('error', 'backup failed', { trigger: 'cron', error: message })
    await reportBackupFailure(env, message)

    throw error
  }
}

const reportTick = async (env: Env): Promise<void> => {
  await runWeeklyReport(env, 'cron')
}

const CRON_JOBS: Record<string, CronJob> = {
  '4,19,34,49 * * * *': { name: 'refresh', run: refreshTick },
  '7 3 * * *': { name: 'backup', run: backupTick },
  '11 6 * * 1': { name: 'report', run: reportTick },
}

export type { CronJob }
export { CRON_JOBS }
