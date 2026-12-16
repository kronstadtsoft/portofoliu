import { cloudflareTest } from '@cloudflare/vitest-pool-workers'
import { defineConfig } from 'vitest/config'

const COMPATIBILITY_DATE = '2026-07-31'

const STAND_IN_SERVICE = 'grant-erasure-stand-in'

// The CMS reaches this worker over a service binding and narrows the stub with a type guard.
// A guard a real stub fails would turn a working erasure into a logged 'unbound', so the pool
// binds a stand-in entrypoint and the guard is checked against a stub workerd itself made.
// The names are literals here: Vite loads this file without transforming its imports, so
// `@portfolio/shared` cannot be read from it.
const standIn = {
  name: STAND_IN_SERVICE,
  modules: true,
  compatibilityDate: COMPATIBILITY_DATE,
  script: `
    import { WorkerEntrypoint } from 'cloudflare:workers'

    export class GrantErasure extends WorkerEntrypoint {
      async revokeUserGrants(userId) {
        return 0
      }
    }
  `,
}

export default defineConfig({
  plugins: [
    cloudflareTest({
      miniflare: {
        compatibilityDate: COMPATIBILITY_DATE,
        compatibilityFlags: ['nodejs_compat'],
        serviceBindings: {
          MCP: { name: STAND_IN_SERVICE, entrypoint: 'GrantErasure' },
        },
        workers: [standIn],
      },
    }),
  ],
  test: {
    include: ['test/**/*.test.ts'],
  },
})
