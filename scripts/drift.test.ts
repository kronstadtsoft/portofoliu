import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { $, serve } from 'bun'
import { report } from './drift'

const NOT_FOUND = 404
const SERVICE_UNAVAILABLE = 503

let reply: () => Response = () => new Response(null, { status: NOT_FOUND })

const server = serve({ port: 0, fetch: () => reply() })

const web = { app: 'web', origin: `http://127.0.0.1:${server.port}` }

let repo = ''

const commits: Record<'first' | 'web' | 'shared' | 'cms', string> = {
  first: '',
  web: '',
  shared: '',
  cms: '',
}

const commit = async (file: string, subject: string): Promise<string> => {
  await $`mkdir -p ${path.dirname(path.join(repo, file))}`
  await writeFile(path.join(repo, file), subject)
  await $`git add -A`.cwd(repo).quiet()
  await $`git -c user.name=drift -c user.email=drift@example.invalid -c commit.gpgsign=false commit -qm ${subject}`
    .cwd(repo)
    .quiet()

  return (await $`git rev-parse HEAD`.cwd(repo).text()).trim()
}

const deployed = (commitSha: string | null): void => {
  reply = () => Response.json({ commit: commitSha })
}

beforeAll(async () => {
  repo = await mkdtemp(path.join(tmpdir(), 'drift-'))
  await $`git init -q`.cwd(repo)
  commits.first = await commit('apps/web/a.txt', 'Start the web app')
  commits.web = await commit('apps/web/b.txt', 'Change the web app')
  commits.shared = await commit('packages/shared/d.txt', 'Change the shared package')
  commits.cms = await commit('apps/cms/c.txt', 'Change the cms only')
  await commit('apps/web/e2e/e.spec.ts', 'Change only the web e2e suite')
  await commit('apps/web/playwright.config.ts', 'Change only the web e2e config')
  await $`git update-ref refs/remotes/origin/main HEAD`.cwd(repo)
})

afterAll(async () => {
  await server.stop()
  await rm(repo, { recursive: true, force: true })
})

describe('the drift report for one worker', () => {
  it('passes when the deploy holds the last change to its surface, whatever another app did', async () => {
    deployed(commits.shared)

    expect(await report(web, repo)).toEqual({
      ok: true,
      line: `portfolio-web matches main: deployed ${commits.shared.slice(0, 7)} includes ${commits.shared.slice(0, 7)}.`,
    })
  })

  it('fails when the deploy lacks a change to the shared package', async () => {
    deployed(commits.web)

    const { ok, line } = await report(web, repo)

    expect(ok).toBe(false)
    expect(line).toContain(`portfolio-web drifted: deployed ${commits.web.slice(0, 7)} lacks`)
    expect(line).toContain(`${commits.shared.slice(0, 7)} Change the shared package`)
    expect(line).not.toContain('Change the cms only')
    expect(line).not.toContain('Change only the web e2e')
    expect(line).toContain('Deploy it with `pnpm --filter web deploy`.')
  })

  it('lists every missing commit when the deploy predates a web change', async () => {
    deployed(commits.first)

    const { line } = await report(web, repo)

    expect(line).toContain(`${commits.web.slice(0, 7)} Change the web app`)
    expect(line).toContain(`${commits.shared.slice(0, 7)} Change the shared package`)
    expect(line).not.toContain('Change the cms only')
  })

  it('fails when the deployed commit is not in the history', async () => {
    deployed('a'.repeat(40))

    expect((await report(web, repo)).line).toContain(
      `the deployed commit ${'a'.repeat(40)} is not on this repository's history.`,
    )
  })

  it('fails when the deploy stamped no commit', async () => {
    deployed(null)

    expect((await report(web, repo)).line).toContain('names no commit')
  })

  it('refuses a value that is not a full SHA before git sees it', async () => {
    deployed('--help')

    expect((await report(web, repo)).line).toContain('"--help", which is not a full commit SHA.')
  })

  it('names the missing main when the checkout has no origin/main', async () => {
    deployed(commits.shared)
    await $`git update-ref -d refs/remotes/origin/main`.cwd(repo)

    try {
      expect((await report(web, repo)).line).toContain(
        'origin/main names no commit for apps/web, packages/shared, pnpm-lock.yaml.',
      )
    } finally {
      await $`git update-ref refs/remotes/origin/main HEAD`.cwd(repo)
    }
  })

  it('fails when the worker has no /version route', async () => {
    reply = () => new Response(null, { status: NOT_FOUND })

    expect((await report(web, repo)).line).toContain(`${web.origin}/version answered 404.`)
  })

  it('retries stale commits until edge propagation catches up', async () => {
    let hits = 0
    reply = () => {
      hits += 1
      return Response.json({ commit: hits < 3 ? commits.web : commits.shared })
    }

    expect(await report(web, repo, { attempts: 4, retryDelayMs: 0 })).toEqual({
      ok: true,
      line: `portfolio-web matches main: deployed ${commits.shared.slice(0, 7)} includes ${commits.shared.slice(0, 7)}.`,
    })
    expect(hits).toBe(3)
  })

  it('retries transient HTTP failures during rollout', async () => {
    let hits = 0
    reply = () => {
      hits += 1
      return hits === 1
        ? new Response(null, { status: SERVICE_UNAVAILABLE })
        : Response.json({ commit: commits.shared })
    }

    expect(await report(web, repo, { attempts: 3, retryDelayMs: 0 })).toEqual({
      ok: true,
      line: `portfolio-web matches main: deployed ${commits.shared.slice(0, 7)} includes ${commits.shared.slice(0, 7)}.`,
    })
    expect(hits).toBe(2)
  })

  it('fails with the drift message after exhausting retry attempts', async () => {
    let hits = 0
    reply = () => {
      hits += 1
      return Response.json({ commit: commits.web })
    }

    const { ok, line } = await report(web, repo, { attempts: 3, retryDelayMs: 0 })

    expect(ok).toBe(false)
    expect(hits).toBe(3)
    expect(line).toContain(`portfolio-web drifted: deployed ${commits.web.slice(0, 7)} lacks`)
  })

  it('fails on the first attempt without retrying invalid SHA responses', async () => {
    let hits = 0
    reply = () => {
      hits += 1
      return Response.json({ commit: '--help' })
    }

    const { ok, line } = await report(web, repo, { attempts: 3, retryDelayMs: 0 })

    expect(ok).toBe(false)
    expect(hits).toBe(1)
    expect(line).toContain('"--help", which is not a full commit SHA.')
  })

  it('fails on the first attempt without retrying when /version names no commit', async () => {
    let hits = 0
    reply = () => {
      hits += 1
      return Response.json({ commit: null })
    }

    const { ok, line } = await report(web, repo, { attempts: 3, retryDelayMs: 0 })

    expect(ok).toBe(false)
    expect(hits).toBe(1)
    expect(line).toContain('names no commit')
  })

  it('fails on the first attempt without retrying when the commit is not in repo history', async () => {
    let hits = 0
    reply = () => {
      hits += 1
      return Response.json({ commit: 'a'.repeat(40) })
    }

    const { ok, line } = await report(web, repo, { attempts: 3, retryDelayMs: 0 })

    expect(ok).toBe(false)
    expect(hits).toBe(1)
    expect(line).toContain(
      `the deployed commit ${'a'.repeat(40)} is not on this repository's history.`,
    )
  })

  it('fails immediately without retrying when origin/main is missing', async () => {
    let hits = 0
    reply = () => {
      hits += 1
      return Response.json({ commit: commits.shared })
    }
    await $`git update-ref -d refs/remotes/origin/main`.cwd(repo)

    try {
      const { ok, line } = await report(web, repo, { attempts: 3, retryDelayMs: 0 })

      expect(ok).toBe(false)
      expect(hits).toBe(0)
      expect(line).toContain(
        'origin/main names no commit for apps/web, packages/shared, pnpm-lock.yaml.',
      )
    } finally {
      await $`git update-ref refs/remotes/origin/main HEAD`.cwd(repo)
    }
  })
})
