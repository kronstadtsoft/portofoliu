import process from 'node:process'
import { $ } from 'bun'
import { describeError } from '../packages/shared/src/http'
import {
  BACKUP_ORIGIN,
  CMS_ORIGIN,
  MCP_ORIGIN,
  PRICES_ORIGIN,
  WEB_ORIGIN,
} from '../packages/shared/src/types'
import type { DeployedVersion } from '../packages/shared/src/version'

const FETCH_TIMEOUT_MS = 10_000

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

const WORKERS: readonly Worker[] = [
  { app: 'backup', origin: BACKUP_ORIGIN },
  { app: 'cms', origin: CMS_ORIGIN },
  { app: 'web', origin: WEB_ORIGIN },
  { app: 'mcp', origin: MCP_ORIGIN },
  { app: 'prices', origin: PRICES_ORIGIN },
]

const deployedCommit = async ({ origin }: Worker): Promise<string> => {
  const url = `${origin}/version`
  const response = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}.`)
  }

  const { commit } = (await response.json()) as DeployedVersion

  if (!commit) {
    throw new Error(`${url} names no commit. The deploy did not stamp DEPLOYED_COMMIT.`)
  }

  if (!FULL_SHA.test(commit)) {
    throw new Error(`${url} names ${JSON.stringify(commit)}, which is not a full commit SHA.`)
  }

  return commit
}

const check = async (worker: Worker, cwd: string): Promise<string> => {
  const deployed = await deployedCommit(worker)
  const surface = [`apps/${worker.app}`, ...SHARED_SURFACE]
  const pathspec = [...surface, ...NOT_SHIPPED]
  const log = await $`git log -1 --format=%H origin/main -- ${pathspec}`.cwd(cwd).nothrow().quiet()
  const latest = log.stdout.toString().trim()

  if (log.exitCode !== 0 || latest === '') {
    throw new Error(
      `origin/main names no commit for ${surface.join(', ')}. Fetch main with full history.`,
    )
  }
  const { exitCode } = await $`git merge-base --is-ancestor ${latest} ${deployed}`
    .cwd(cwd)
    .nothrow()
    .quiet()

  if (exitCode === NOT_AN_ANCESTOR) {
    const missing = await $`git log --oneline ${deployed}..origin/main -- ${pathspec}`
      .cwd(cwd)
      .text()

    throw new Error(`deployed ${deployed.slice(0, 7)} lacks these commits:\n${missing}`)
  }

  if (exitCode !== 0) {
    throw new Error(`the deployed commit ${deployed} is not on this repository's history.`)
  }

  return `deployed ${deployed.slice(0, 7)} includes ${latest.slice(0, 7)}.`
}

const report = async (worker: Worker, cwd = process.cwd()): Promise<Report> => {
  const name = `portfolio-${worker.app}`

  try {
    return { ok: true, line: `${name} matches main: ${await check(worker, cwd)}` }
  } catch (error) {
    return {
      ok: false,
      line: `${name} drifted: ${describeError(error)}\nDeploy it with \`pnpm --filter ${worker.app} deploy\`.`,
    }
  }
}

if (import.meta.main) {
  const reports = await Promise.all(WORKERS.map((worker) => report(worker)))

  for (const { ok, line } of reports) {
    ;(ok ? console.log : console.error)(line)
  }

  if (reports.some(({ ok }) => !ok)) {
    process.exit(1)
  }
}

export { report }
