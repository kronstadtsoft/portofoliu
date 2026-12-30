import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Stamps `DEPLOYED_COMMIT` into the Build Output worker config before `cf deploy --prebuilt`,
// replacing `wrangler deploy --var DEPLOYED_COMMIT:$(git rev-parse HEAD)`.
const ROOT = resolve(import.meta.dirname, '..')
const CONFIG_PATH = join(ROOT, '.cloudflare/output/v1/workers/default/worker.config.json')

const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
const config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as {
  env?: Record<string, unknown>
}
config.env = {
  ...config.env,
  DEPLOYED_COMMIT: { type: 'text', value: commit },
}
writeFileSync(CONFIG_PATH, JSON.stringify(config))
