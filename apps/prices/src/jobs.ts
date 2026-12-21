import { describeError } from '@portfolio/shared'
import {
  clearHousekeepingFailure,
  reportHousekeepingFailure,
  reportRunFailure,
  reviewRun,
} from './alerts'
import { beat } from './heartbeat'
import { type ChoreOutcome, isFailedChore, keepHouse } from './housekeeping'
import { refreshOnce } from './refresh'
import { logRunFailure, type RunSummary } from './run'
import { runWeeklyReport } from './weeklyReport'

type CronJobName = 'refresh' | 'housekeeping' | 'report'

interface CronJob {
  readonly name: CronJobName
  readonly run: (env: Env) => Promise<void>
}

interface HousekeepingJobResult {
  readonly chores: readonly ChoreOutcome[]
  readonly failed: readonly ChoreOutcome[]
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

const runHousekeepingJob = async (env: Env): Promise<HousekeepingJobResult> => {
  const chores = await keepHouse(env)
  const failed = chores.filter(isFailedChore)

  if (failed.length === 0) {
    await beat(env, 'housekeeping')
    await clearHousekeepingFailure(env)
  } else {
    await reportHousekeepingFailure(env, failed)
  }

  return { chores, failed }
}

const housekeepingTick = async (env: Env): Promise<void> => {
  const { failed } = await runHousekeepingJob(env)

  if (failed.length > 0) {
    throw new Error(
      `housekeeping failed for ${failed.map((outcome) => `${outcome.chore} (${outcome.status === null ? 'error' : `HTTP ${outcome.status}`})`).join(', ')}`,
    )
  }
}

const reportTick = async (env: Env): Promise<void> => {
  await runWeeklyReport(env, 'cron')
}

const CRON_JOBS: Record<string, CronJob> = {
  '4,19,34,49 * * * *': { name: 'refresh', run: refreshTick },
  '7 3 * * *': { name: 'housekeeping', run: housekeepingTick },
  '11 6 * * 1': { name: 'report', run: reportTick },
}

export type { CronJob, CronJobName, HousekeepingJobResult }
export { CRON_JOBS, runHousekeepingJob }
