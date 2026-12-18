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

interface Waiting {
  readonly owner: number | null
  readonly start: () => Promise<void>
}

const waiting: Waiting[] = []

let busy = false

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

    if (owner === null) {
      lastRun = summary
      lastRunError = summary.errors.length > 0 ? summary.errors.join(' | ') : null
    }
    log(summary.errors.length > 0 ? 'error' : 'info', 'refresh finished', { summary })

    return summary
  } catch (error) {
    const message = describeError(error)

    if (owner === null) {
      lastRunError = message
    }
    log('error', 'refresh aborted', { trigger, owner, error: message })

    throw error
  }
}

const keyOf = (owner: number | null): string =>
  owner === null ? EVERY_TENANT : `owner:${String(owner)}`

// Runs never overlap, so no two runs write the same member's rows or add up their upstream
// requests. When a run ends, a waiting fleet run goes next, ahead of any member's.
const pump = (): void => {
  if (busy) {
    return
  }

  const fleet = waiting.findIndex((entry) => entry.owner === null)
  const [next] = waiting.splice(Math.max(fleet, 0), 1)

  if (next === undefined) {
    return
  }

  busy = true
  void next.start().finally(() => {
    busy = false
    pump()
  })
}

// A request joins a run of the same scope that has not finished yet rather than queueing a
// second one.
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

  const run = new Promise<RunSummary>((resolve, reject) => {
    waiting.push({
      owner,
      start: () =>
        refresh(env, trigger, owner)
          .finally(() => {
            scheduled.delete(key)
          })
          .then(resolve, reject),
    })
  })

  scheduled.set(key, run)
  pump()

  return run
}

const fleetRefreshScheduled = (): boolean => scheduled.has(EVERY_TENANT)

const lastRunDetail = (): LastRun => ({ lastRun, lastRunError })

export type { LastRun }
export { fleetRefreshScheduled, lastRunDetail, refreshOnce }
