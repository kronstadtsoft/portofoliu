import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertSafeE2eEnvironment } from './origin-guard'

const HERE = dirname(fileURLToPath(import.meta.url))

export const WEB_ROOT = join(HERE, '..', '..')

assertSafeE2eEnvironment(WEB_ROOT)

export const E2E_PORT = 5199

export const SESSION_STATE_PATH = join(HERE, '..', '.auth', 'session.local')
