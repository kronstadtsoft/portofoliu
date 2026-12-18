import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunSummary } from '../src/run'

const started: (number | null)[] = []
const pending = new Map<number | null, (summary: RunSummary) => void>()

vi.mock('../src/run', () => ({
  runRefresh: (_env: Env, trigger: string, _deadline?: number, owner: number | null = null) => {
    started.push(owner)
    return new Promise<RunSummary>((resolve) => {
      pending.set(owner, (done) => resolve({ ...done, trigger } as RunSummary))
    })
  },
}))

const { lastRunDetail, refreshOnce } = await import('../src/refresh')

const summary = (errors: readonly string[] = []) => ({ errors }) as unknown as RunSummary

const finish = async (owner: number | null, errors: readonly string[] = []): Promise<void> => {
  await vi.waitFor(() => {
    if (!pending.has(owner)) {
      throw new Error(`no run for ${String(owner)} has started`)
    }
  })
  pending.get(owner)?.(summary(errors))
  pending.delete(owner)
}

afterEach(() => {
  started.length = 0
  pending.clear()
})

describe('refreshOnce', () => {
  it('starts the fleet run when the member run in progress ends, ahead of members queued', async () => {
    const first = refreshOnce({} as Env, 'member', 7)
    const second = refreshOnce({} as Env, 'member', 8)
    const fleet = refreshOnce({} as Env, 'cron')

    await finish(7)
    await finish(null)
    await finish(8)
    await Promise.all([first, second, fleet])

    expect(started).toEqual([7, null, 8])
  })

  it('keeps the last fleet run for the health answer, whatever members ran since', async () => {
    const fleet = refreshOnce({} as Env, 'cron')
    await finish(null)
    await fleet

    const member = refreshOnce({} as Env, 'member', 7)
    await finish(7, ['tenant 7: holdings lookup: the CMS answered 500'])
    await member

    expect(lastRunDetail()).toMatchObject({ lastRun: { trigger: 'cron' }, lastRunError: null })
  })
})
