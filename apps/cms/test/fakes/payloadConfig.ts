import {
  getPayload,
  type Payload,
  type SanitizedCollectionConfig,
  type SanitizedConfig,
} from 'payload'
import { vi } from 'vitest'
import { sqliteD1 } from './database'

/** The real payload.config.ts, with the bindings wrangler would hand it. */
const payloadConfig = async (bindings: Record<string, unknown> = {}): Promise<SanitizedConfig> => {
  vi.stubEnv('PAYLOAD_SECRET', 'a-test-secret-that-signs-nothing-real')
  vi.doMock('wrangler', () => ({
    getPlatformProxy: () => Promise.resolve({ env: bindings }),
  }))
  const { default: config } = await import('../../src/payload.config')
  return config
}

// Not a static import: the generated migrations do not typecheck under this package's settings.
const MIGRATIONS = new URL('../../src/migrations/index.ts', import.meta.url).pathname

const PAYLOAD_OWN = /^payload-/

/** Every collection payload.config.ts registers, without the ones Payload adds for itself. */
const registeredCollections = async (): Promise<readonly SanitizedCollectionConfig[]> =>
  (await payloadConfig()).collections.filter(({ slug }) => !PAYLOAD_OWN.test(slug))

interface RealPayload {
  readonly payload: Payload
  readonly sqlite: ReturnType<typeof sqliteD1>['sqlite']
}

/** Payload on its real config and D1 adapter, over an empty database at the latest migration. */
const realPayload = async (): Promise<RealPayload> => {
  const { binding, sqlite } = sqliteD1()
  const config = await payloadConfig({ D1: binding })
  // Outside production Payload otherwise reports to its telemetry service and starts a process
  // that rewrites payload-types.ts, and that process outlives the tests.
  const payload = await getPayload({
    config: {
      ...config,
      telemetry: false,
      typescript: { ...config.typescript, autoGenerate: false },
    },
  })
  payload.logger.level = 'error'
  const { migrations } = await import(MIGRATIONS)
  await payload.db.migrate({ migrations })
  return { payload, sqlite }
}

export { realPayload, registeredCollections }
