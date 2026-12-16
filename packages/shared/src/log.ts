type LogLevel = 'error' | 'info' | 'warn'

type WorkerLog = (level: LogLevel, msg: string, extra?: Record<string, unknown>) => void

/**
 * The console method is the severity: Workers Logs reads the level off the channel, not off
 * the JSON, so an error written with `console.log` cannot be filtered to as an error. Bound
 * through arrows because these are called detached from `console`.
 */
const CHANNEL: Record<LogLevel, (line: string) => void> = {
  error: (line) => {
    console.error(line)
  },
  info: (line) => {
    console.log(line)
  },
  warn: (line) => {
    console.warn(line)
  },
}

/**
 * `wrangler tail` interleaves every worker on the account, so a line without `service` is a
 * line nobody can filter to.
 */
const workerLog =
  (service: string): WorkerLog =>
  (level, msg, extra = {}) => {
    CHANNEL[level](JSON.stringify({ level, service, msg, ...extra }))
  }

/**
 * One wording for every missing binding, so the phrase `docs/operations.md` tells an operator
 * to search for matches all of them rather than whichever one it was written against.
 */
const bindingMissing = (binding: string, block: string, consequence: string): string =>
  `${binding} is not bound to this worker, so ${consequence}. Add it to the "${block}" ` +
  "block of this worker's wrangler.jsonc and redeploy."

export type { WorkerLog }
export { bindingMissing, workerLog }
