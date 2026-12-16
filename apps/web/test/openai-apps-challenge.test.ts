import { RouterContextProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { cloudflareContext } from '../app/lib/context'
import { loader } from '../app/routes/openai-apps-challenge'

const answerFor = (env: Partial<Env>): Response => {
  const context = new RouterContextProvider()
  context.set(cloudflareContext, { env: env as Env, ctx: {} as ExecutionContext })

  return loader({
    context,
    params: {},
    request: new Request('https://portofoliu.app/.well-known/openai-apps-challenge'),
  } as never)
}

describe('GET /.well-known/openai-apps-challenge', () => {
  it('answers 404 when OPENAI_APPS_CHALLENGE is unset or blank', () => {
    expect(answerFor({}).status).toBe(404)
    expect(answerFor({ OPENAI_APPS_CHALLENGE: '   ' }).status).toBe(404)
  })

  it('returns the trimmed challenge token as plain text when configured', async () => {
    const response = answerFor({ OPENAI_APPS_CHALLENGE: '  challenge-token-123  ' })

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.text()).toBe('challenge-token-123')
  })
})
