import { RouterContextProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { cloudflareContext } from '../app/lib/context'
import { loader } from '../app/routes/version'

const answerFor = (env: Partial<Env>): Response => {
  const context = new RouterContextProvider()
  context.set(cloudflareContext, { env: env as Env, ctx: {} as ExecutionContext })

  return loader({
    context,
    params: {},
    request: new Request('https://portofoliu.app/version'),
  } as never)
}

describe('GET /version', () => {
  it('names the commit the deploy stamped', async () => {
    const response = answerFor({ DEPLOYED_COMMIT: 'abc1234' })

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ commit: 'abc1234' })
  })

  it('answers a null commit when the deploy did not stamp one', async () => {
    expect(await answerFor({}).json()).toEqual({ commit: null })
  })
})
