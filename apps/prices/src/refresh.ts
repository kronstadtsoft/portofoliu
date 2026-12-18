import { describeError } from '@portfolio/shared'
import { log } from './log'
import { type RunSummary, type RunTrigger, runRefresh } from './run'

interface LastRun {
  readonly lastRun: RunSummary | null
  readonly lastRunError: string | null
}

const EVERY_TENANT = 'all'

const MEMBER_DEADLINE_MS = 20_000

let lastRun: RunSummary | null = null

let lastRunError: string | null = null

const scheduled = new Map<string, Promise<RunSummary>>()

let tail: Promise<unknown> = Promise.resolve()

const refresh = async (
  env: Env,
  trigger: RunTrigger,
  owner: number | null,
): Promise<RunSummary> => {
  try {
    const summary =
      owner === null
        ? await runRefresh(env, trigger)
        : await runRefresh(env, trigger, MEMBER_DEADLINE_MS, owner)

    lastRun = summary
    lastRunError = summary.errors.length > 0 ? summary.errors.join(' | ') : null
    log(summary.errors.length > 0 ? 'error' : 'info', 'refresh finished', { summary })

    return summary
  } catch (error) {
    const message = describeError(error)

    lastRunError = message
    log('error', 'refresh aborted', { trigger, owner, error: message })

    throw error
  }
}

const keyOf = (owner: number | null): string =>
  owner === null ? EVERY_TENANT : `owner:${String(owner)}`

// Runs in one isolate go one at a time, so a member's refresh never adds to the upstream
// concurrency of a run already going. A request joins a run of the same scope that has not
// finished yet rather than queueing a second one.
const refreshOnce = (
  env: Env,
  trigger: RunTrigger,
  owner: number | null = null,
): Promise<RunSummary> => {
  const key = keyOf(owner)
  const joined = scheduled.get(key)

  if (joined !== undefined) {
    log('info', 'joined the refresh already scheduled', { trigger, owner })

    return joined
  }

  const started = tail
    .then(() => refresh(env, trigger, owner))
    .finally(() => {
      scheduled.delete(key)
    })

  tail = started.catch(() => undefined)
  scheduled.set(key, started)

  return started
}

const fleetRefreshScheduled = (): boolean => scheduled.has(EVERY_TENANT)

const lastRunDetail = (): LastRun => ({ lastRun, lastRunError })

export type { LastRun }
export { fleetRefreshScheduled, lastRunDetail, refreshOnce }
