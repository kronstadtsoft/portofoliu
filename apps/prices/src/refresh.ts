import { describeError } from '@portfolio/shared'
import { log } from './log'
import { type RunSummary, type RunTrigger, runRefresh } from './run'

interface LastRun {
  readonly lastRun: RunSummary | null
  readonly lastRunError: string | null
}

let lastRun: RunSummary | null = null

let lastRunError: string | null = null

let inFlight: Promise<RunSummary> | null = null

const refresh = async (env: Env, trigger: RunTrigger): Promise<RunSummary> => {
  try {
    const summary = await runRefresh(env, trigger)

    lastRun = summary
    lastRunError = summary.errors.length > 0 ? summary.errors.join(' | ') : null
    log(summary.errors.length > 0 ? 'error' : 'info', 'refresh finished', { summary })

    return summary
  } catch (error) {
    const message = describeError(error)

    lastRunError = message
    log('error', 'refresh aborted', { trigger, error: message })

    throw error
  }
}

const refreshOnce = (env: Env, trigger: RunTrigger): Promise<RunSummary> => {
  const running = inFlight

  if (running !== null) {
    log('info', 'joined the refresh already in flight', { trigger })

    return running
  }

  const started = refresh(env, trigger).finally(() => {
    inFlight = null
  })

  inFlight = started

  return started
}

const lastRunDetail = (): LastRun => ({ lastRun, lastRunError })

export type { LastRun }
export { lastRunDetail, refreshOnce }
