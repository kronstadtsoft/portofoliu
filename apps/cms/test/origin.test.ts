import { CMS_ORIGIN } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import wranglerSource from '../wrangler.jsonc?raw'

interface WranglerConfig {
  readonly routes?: readonly { readonly pattern?: string; readonly custom_domain?: boolean }[]
}

const withoutComments = (source: string): string =>
  source
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n')

const config = JSON.parse(withoutComments(wranglerSource)) as WranglerConfig

describe('the CMS origin', () => {
  it('is the host wrangler publishes as a custom domain', () => {
    expect(config.routes?.map((route) => route.pattern)).toEqual([new URL(CMS_ORIGIN).host])
  })

  it('is served over exactly one custom domain', () => {
    expect(config.routes).toHaveLength(1)
    expect(config.routes?.[0]?.custom_domain).toBe(true)
  })
})
