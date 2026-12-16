import { describe, expect, it, vi } from 'vitest'

const env: { DEPLOYED_COMMIT?: string } = {}

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env }) }))

const { GET } = await import('../src/app/(frontend)/version/route')

describe('GET /version', () => {
  it('names the commit the deploy stamped', async () => {
    env.DEPLOYED_COMMIT = 'abc1234'
    const response = GET()

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ commit: 'abc1234' })
  })

  it('answers a null commit when the deploy did not stamp one', async () => {
    delete env.DEPLOYED_COMMIT

    expect(await GET().json()).toEqual({ commit: null })
  })
})
