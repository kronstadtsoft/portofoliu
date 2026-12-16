import process from 'node:process'
import { $ } from 'bun'
import { describeError, sleep } from '../packages/shared/src/http'
import {
  BACKUP_ORIGIN,
  CMS_ORIGIN,
  MCP_ORIGIN,
  PRICES_ORIGIN,
  WEB_ORIGIN,
} from '../packages/shared/src/types'
import type { DeployedVersion } from '../packages/shared/src/version'

const FETCH_TIMEOUT_MS = 10_000

const DEFAULT_ATTEMPTS = 1
const WAIT_ATTEMPTS = 12
const DEFAULT_RETRY_DELAY_MS = 5000

const NOT_AN_ANCESTOR = 1

const FULL_SHA = /^[0-9a-f]{40}$/u

const SHARED_SURFACE = ['packages/shared', 'pnpm-lock.yaml']

const NOT_SHIPPED = [
  'apps/*/test/**',
  'apps/*/vitest.config.ts',
  'apps/*/README.md',
  'apps/*/.claude/**',
  'apps/web/e2e/**',
  'apps/web/playwright.config.ts',
  'apps/web/tsconfig.e2e.json',
  'packages/shared/test/**',
  '**/*.test.ts',
].map((glob) => `:(exclude,glob)${glob}`)

interface Worker {
  readonly app: string
  readonly origin: string
}

interface Report {
  readonly ok: boolean
  readonly line: string
}

interface ReportOptions {
  readonly attempts?: number
  readonly retryDelayMs?: number
}

interface CheckFailure {
  readonly ok: false
  readonly retryable: boolean
  readonly message: string
}

type VersionResult = { readonly ok: true; readonly commit: string } | CheckFailure

type TargetResult =
  | { readonly ok: true; readonly latest: string; readonly pathspec: readonly string[] }
  | CheckFailure

type CheckResult = { readonly ok: true; readonly detail: string } | CheckFailure

const WORKERS: readonly Worker[] = [
  { app: 'backup', origin: BACKUP_ORIGIN },
  { app: 'cms', origin: CMS_ORIGIN },
  { app: 'web', origin: WEB_ORIGIN },
  { app: 'mcp', origin: MCP_ORIGIN },
  { app: 'prices', origin: PRICES_ORIGIN },
]

const deployedCommit = async ({ origin }: Worker): Promise<VersionResult> => {
  const url = `${origin}/version`
  let response: Response

  try {
    response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  } catch (error) {
    return { ok: false, retryable: true, message: describeError(error) }
  }

  if (!response.ok) {
    return { ok: false, retryable: true, message: `${url} answered ${response.status}.` }
  }

  let body: unknown

  try {
    body = await response.json()
  } catch (error) {
    return { ok: false, retryable: true, message: describeError(error) }
  }

  const commit: unknown =
    typeof body === 'object' && body !== null && 'commit' in body
      ? (body as Partial<DeployedVersion>).commit
      : undefined

  if (commit === undefined || commit === null || commit === '') {
    return {
      ok: false,
      retryable: false,
      message: `${url} names no commit. The deploy did not stamp DEPLOYED_COMMIT.`,
    }
  }

  if (typeof commit !== 'string' || !FULL_SHA.test(commit)) {
    return {
      ok: false,
      retryable: false,
      message: `${url} names ${JSON.stringify(commit)}, which is not a full commit SHA.`,
    }
  }

  return { ok: true, commit }
}

const latestCommit = async (worker: Worker, cwd: string): Promise<TargetResult> => {
  const surface = [`apps/${worker.app}`, ...SHARED_SURFACE]
  const pathspec = [...surface, ...NOT_SHIPPED]
  const log = await $`git log -1 --format=%H origin/main -- ${pathspec}`.cwd(cwd).nothrow().quiet()
  const latest = log.stdout.toString().trim()

  if (log.exitCode !== 0 || latest === '') {
    return {
      ok: false,
      retryable: false,
      message: `origin/main names no commit for ${surface.join(', ')}. Fetch main with full history.`,
    }
  }

  return { ok: true, latest, pathspec }
}

const checkOnce = async (
  worker: Worker,
  cwd: string,
  latest: string,
  pathspec: readonly string[],
): Promise<CheckResult> => {
  const version = await deployedCommit(worker)

  if (!version.ok) {
    return version
  }

  const { commit: deployed } = version
  const { exitCode } = await $`git merge-base --is-ancestor ${latest} ${deployed}`
    .cwd(cwd)
    .nothrow()
    .quiet()

  if (exitCode === NOT_AN_ANCESTOR) {
    const missing = await $`git log --oneline ${deployed}..origin/main -- ${pathspec}`
      .cwd(cwd)
      .text()

    return {
      ok: false,
      retryable: true,
      message: `deployed ${deployed.slice(0, 7)} lacks these commits:\n${missing}`,
    }
  }

  if (exitCode !== 0) {
    return {
      ok: false,
      retryable: false,
      message: `the deployed commit ${deployed} is not on this repository's history.`,
    }
  }

  return { ok: true, detail: `deployed ${deployed.slice(0, 7)} includes ${latest.slice(0, 7)}.` }
}

const check = async (worker: Worker, cwd: string, options: ReportOptions): Promise<CheckResult> => {
  const attempts = Math.max(1, Math.trunc(options.attempts ?? DEFAULT_ATTEMPTS) || DEFAULT_ATTEMPTS)
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS)
  const target = await latestCommit(worker, cwd)

  if (!target.ok) {
    return target
  }

  for (let attempt = 1; ; attempt += 1) {
    const result = await checkOnce(worker, cwd, target.latest, target.pathspec)

    if (result.ok || !result.retryable || attempt >= attempts) {
      return result
    }

    if (retryDelayMs > 0) {
      await sleep(retryDelayMs)
    }
  }
}

const report = async (
  worker: Worker,
  cwd = process.cwd(),
  options: ReportOptions = {},
): Promise<Report> => {
  const name = `portfolio-${worker.app}`
  const drifted = (message: string): Report => ({
    ok: false,
    line: `${name} drifted: ${message}\nDeploy it with \`pnpm --filter ${worker.app} deploy\`.`,
  })

  try {
    const result = await check(worker, cwd, options)

    return result.ok
      ? { ok: true, line: `${name} matches main: ${result.detail}` }
      : drifted(result.message)
  } catch (error) {
    return drifted(describeError(error))
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const wait = args.includes('--wait')
  const unknown = args.filter((arg) => arg !== '--wait')

  if (unknown.length > 0) {
    console.error(
      `Unknown argument(s): ${unknown.join(', ')}. Usage: bun run scripts/drift.ts [--wait]`,
    )
    process.exit(1)
  }

  const options: ReportOptions = wait ? { attempts: WAIT_ATTEMPTS } : {}
  const reports = await Promise.all(WORKERS.map((worker) => report(worker, process.cwd(), options)))

  for (const { ok, line } of reports) {
    ;(ok ? console.log : console.error)(line)
  }

  if (reports.some(({ ok }) => !ok)) {
    process.exit(1)
  }
}

export type { ReportOptions }
export { report }
