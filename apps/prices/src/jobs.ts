import { describeError } from '@portfolio/shared'
import { reportRunFailure, reviewRun } from './alerts'
import { beat } from './heartbeat'
import { keepHouse } from './housekeeping'
import { refreshOnce } from './refresh'
import { logRunFailure, type RunSummary } from './run'
import { runWeeklyReport } from './weeklyReport'

type CronJobName = 'refresh' | 'housekeeping' | 'report'

interface CronJob {
  readonly name: CronJobName
  readonly run: (env: Env) => Promise<void>
}

const failScheduled = async (env: Env, error: unknown): Promise<never> => {
  const message = describeError(error)

  try {
    await logRunFailure(env, 'cron', message)
  } catch {
    // Already logged below via alert delivery.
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

const housekeepingTick = async (env: Env): Promise<void> => {
  await keepHouse(env)
}

const reportTick = async (env: Env): Promise<void> => {
  await runWeeklyReport(env, 'cron')
}

const CRON_JOBS: Record<string, CronJob> = {
  '4,19,34,49 * * * *': { name: 'refresh', run: refreshTick },
  '7 3 * * *': { name: 'housekeeping', run: housekeepingTick },
  '11 6 * * 1': { name: 'report', run: reportTick },
}

export type { CronJob, CronJobName }
export { CRON_JOBS }
