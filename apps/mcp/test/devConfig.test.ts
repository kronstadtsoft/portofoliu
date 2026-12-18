import { MCP_ORIGIN } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import proxyJsonc from '../dev/cms-proxy/wrangler.jsonc?raw'
import devJsonc from '../dev/wrangler.jsonc?raw'
import wranglerJsonc from '../wrangler.jsonc?raw'

interface WorkerConfig {
  readonly name: string
  readonly main: string
  readonly routes?: unknown
  readonly compatibility_date?: string
  readonly compatibility_flags?: readonly string[]
  readonly ratelimits?: unknown
  readonly services?: readonly { readonly binding: string; readonly service: string }[]
  readonly kv_namespaces?: readonly { readonly binding: string; readonly id: string }[]
  readonly dev?: { readonly host?: string; readonly upstream_protocol?: string }
}

const parsed = (jsonc: string): WorkerConfig =>
  JSON.parse(
    jsonc
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('//'))
      .join('\n'),
  ) as WorkerConfig

const production = parsed(wranglerJsonc)

const dev = parsed(devJsonc)

const proxy = parsed(proxyJsonc)

const MCP_HOST = new URL(MCP_ORIGIN).host

const DEPLOYED_WORKERS = ['portfolio-cms', 'portfolio-web', 'portfolio-mcp', 'portfolio-prices']

const namespaceIds = (config: WorkerConfig): readonly string[] =>
  (config.kv_namespaces ?? []).map((namespace) => namespace.id)

const bindingNames = (config: WorkerConfig) => ({
  services: (config.services ?? []).map((service) => service.binding),
  kv: (config.kv_namespaces ?? []).map((namespace) => namespace.binding),
})

describe('the configs the MCP worker runs from locally', () => {
  it('name the CMS stand-in as no deployed worker is named', () => {
    expect(DEPLOYED_WORKERS).not.toContain(proxy.name)
    expect(proxy.routes).toBeUndefined()
  })

  it('keep the MCP name the CMS binds to, with no route and no real namespace', () => {
    expect(dev.name).toBe(production.name)
    expect(dev.routes).toBeUndefined()
    expect(namespaceIds(dev)).not.toContain(namespaceIds(production)[0])
  })

  it('present each request at the origin every token names as its audience', () => {
    expect(dev.dev).toMatchObject({ host: MCP_HOST, upstream_protocol: 'https' })
  })

  it('bind the CMS to the local proxy', () => {
    expect(dev.services).toEqual([{ binding: 'CMS', service: proxy.name }])
  })

  it('run the production worker as production configures it', () => {
    expect(dev.main).toBe('../src/index.ts')
    expect(dev.compatibility_date).toBe(production.compatibility_date)
    expect(dev.compatibility_flags).toEqual(production.compatibility_flags)
    expect(dev.ratelimits).toEqual(production.ratelimits)
    expect(bindingNames(dev)).toEqual(bindingNames(production))
  })
})
