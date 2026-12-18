import { afterEach, describe, expect, it, vi } from 'vitest'
import { refreshPrices } from '../app/lib/portfolio.server'

const env = {
  PRICES_DEV_URL: 'http://prices.test',
  REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
} as unknown as Env

const answering = (status: number) => {
  const sent: Request[] = []
  vi.stubGlobal('fetch', (input: string, init: RequestInit) => {
    sent.push(new Request(input, init))
    return Promise.resolve(new Response('{}', { status }))
  })
  return sent
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('refreshPrices', () => {
  it('asks the prices worker for one member’s refresh', async () => {
    const sent = answering(200)
    expect(await refreshPrices(env, 7)).toMatchObject({ state: 'ok' })
    expect(sent).toHaveLength(1)
    expect(sent[0]?.headers.get('content-type')).toBe('application/json')
    expect(await sent[0]?.json()).toEqual({ owner: 7 })
  })

  it('asks nothing of the prices worker once the member is over the refresh limit', async () => {
    const sent = answering(200)
    const keys: string[] = []
    const limited = {
      ...env,
      EXPORT_LIMITER: {
        limit: ({ key }: { key: string }) => {
          keys.push(key)
          return Promise.resolve({ success: false })
        },
      },
    } as unknown as Env
    expect(await refreshPrices(limited, 7)).toMatchObject({
      state: 'failed',
      message: 'Please wait a minute before refreshing prices again.',
    })
    expect(keys).toEqual(['refresh:7'])
    expect(sent).toEqual([])
  })

  it('tells the member quietly that a run for every account is under way', async () => {
    answering(202)
    expect(await refreshPrices(env, 7)).toMatchObject({
      state: 'skipped',
      message: expect.stringContaining('Reload in a minute'),
    })
  })
})
