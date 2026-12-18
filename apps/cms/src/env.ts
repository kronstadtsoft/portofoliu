import { getCloudflareContext } from '@opennextjs/cloudflare'
import { type GrantErasureRpc, isGrantErasureRpc } from '@portfolio/shared'
import type { Payload } from 'payload'

type SecretName = 'SIGNUP_SECRET' | 'MCP_FRONT_DOOR_SECRET' | 'MCP_GRANT_PUBLIC_KEY'

const fromBinding = (name: SecretName): string => {
  try {
    return getCloudflareContext().env[name] ?? ''
  } catch {
    return ''
  }
}

const fromProcess = (name: SecretName): string => {
  try {
    return process.env[name] ?? ''
  } catch {
    return ''
  }
}

const secret = (name: SecretName): string => fromBinding(name) || fromProcess(name)

export const frontDoorSecret = (): string => secret('SIGNUP_SECRET')

export const mcpFrontDoorSecret = (): string => secret('MCP_FRONT_DOOR_SECRET')

const DEFAULT_MEMBER_CAP = 150

const memberCapSetting = (): string => {
  try {
    return getCloudflareContext().env.MEMBER_CAP ?? ''
  } catch {
    return process.env['MEMBER_CAP'] ?? ''
  }
}

export const memberCap = (): number => {
  const parsed = Number.parseInt(memberCapSetting(), 10)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : DEFAULT_MEMBER_CAP
}

export const mcpGrantPublicKey = (): string => secret('MCP_GRANT_PUBLIC_KEY')

// Four states, and each sends an operator somewhere different: no Cloudflare context is a CLI
// run or a test, where there was never a grant to revoke; no binding is a deploy fault; a
// binding whose worker does not answer is an outage. Collapsing the last two tells an operator
// to add a `services` block that is already there.
export type GrantErasureReach = GrantErasureRpc | 'unbound' | 'unreachable' | 'off-worker'

export const mcpGrantErasure = (): GrantErasureReach => {
  let mcp: CloudflareEnv['MCP']
  try {
    // Read off the generated env, so dropping the `services` block fails typecheck.
    mcp = getCloudflareContext().env.MCP
  } catch {
    return 'off-worker'
  }

  if (mcp === undefined) {
    return 'unbound'
  }

  try {
    return isGrantErasureRpc(mcp) ? mcp : 'unbound'
  } catch {
    // A stub for a worker that is not running throws on every property access, `in` included.
    return 'unreachable'
  }
}

// The same split as grant erasure: off-worker is a CLI run or a test, where no file or ledger
// exists to act on, and only a worker without the binding is a fault worth logging.
export type BucketReach = R2Bucket | 'unbound' | 'off-worker'

export type BucketSource = () => BucketReach

// In development Payload's D1 comes from wrangler's platform proxy, and getCloudflareContext()
// opens a second local emulator on the same SQLite file, so writes through one lock out reads
// through the other (SQLITE_BUSY_SNAPSHOT). Raw SQL runs on the binding Payload holds, which in
// production is the same D1.
export const database = (payload: Payload): D1Database =>
  (payload.db as unknown as { binding: D1Database }).binding

const bucket = (name: 'R2' | 'ERASURE_LEDGER'): BucketReach => {
  let env: CloudflareEnv
  try {
    env = getCloudflareContext().env
  } catch {
    return 'off-worker'
  }

  return env[name] ?? 'unbound'
}

export const artifactBucket = (): BucketReach => bucket('R2')

export const erasureLedger = (): BucketReach => bucket('ERASURE_LEDGER')

// Next inlines this at build time, so it is fixed per bundle: true in the deployed worker.
export const productionBuild = process.env.NODE_ENV === 'production'
