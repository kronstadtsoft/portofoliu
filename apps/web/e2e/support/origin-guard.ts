import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

const PRODUCTION_DOMAIN = 'portofoliu.app'

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/

const ORIGIN_KEYS = [
  'BASE_URL',
  'CMS_URL',
  'CMS_DEV_URL',
  'MCP_URL',
  'MCP_DEV_URL',
  'PRICES_URL',
  'PRICES_DEV_URL',
] as const

export function isProductionHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.+$/, '')
  return normalized === PRODUCTION_DOMAIN || normalized.endsWith(`.${PRODUCTION_DOMAIN}`)
}

function parseHostname(raw: string): string | null {
  try {
    return new URL(raw).hostname
  } catch {
    try {
      return new URL(`https://${raw}`).hostname
    } catch {
      return null
    }
  }
}

/**
 * Refuses any configured E2E target whose hostname is `portofoliu.app` or `*.portofoliu.app`.
 * Returns the trimmed origin without trailing slashes, or an empty string when unset.
 */
export function assertNonProductionOrigin(origin: string, source: string): string {
  const trimmed = origin.trim()
  if (trimmed === '') {
    return ''
  }
  const hostname = parseHostname(trimmed)
  if (hostname === null || hostname === '') {
    throw new Error(`E2E origin guard: ${source} is not a valid URL (${trimmed}).`)
  }
  if (isProductionHostname(hostname)) {
    throw new Error(
      `Refusing to run E2E against production host "${hostname}" (${source}=${trimmed}). ` +
        `E2E tests must never target ${PRODUCTION_DOMAIN} or *.${PRODUCTION_DOMAIN}.`,
    )
  }
  return trimmed.replace(/\/+$/, '')
}

export function assertSafeOriginsFromMap(
  entries: ReadonlyMap<string, string>,
  sourcePrefix: string,
): void {
  for (const key of ORIGIN_KEYS) {
    const value = entries.get(key)
    if (value !== undefined && value.trim() !== '') {
      assertNonProductionOrigin(value, `${sourcePrefix}:${key}`)
    }
  }
}

export function assertSafeProcessEnv(): void {
  for (const key of ORIGIN_KEYS) {
    const value = process.env[key]
    if (value !== undefined && value.trim() !== '') {
      assertNonProductionOrigin(value, `env:${key}`)
    }
  }
}

function readOptionalDevVars(devVarsPath: string): ReadonlyMap<string, string> | null {
  let text: string
  try {
    text = readFileSync(devVarsPath, 'utf8')
  } catch (error) {
    if (error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null
    }
    throw error
  }
  const values = new Map<string, string>()
  for (const line of text.split('\n')) {
    const match = ASSIGNMENT.exec(line.trim())
    if (match !== null) {
      const name = match[1] ?? ''
      values.set(name, (match[2] ?? '').replace(/^["']|["']$/g, ''))
    }
  }
  return values
}

export function assertSafeE2eEnvironment(webRoot: string): void {
  assertSafeProcessEnv()
  const devVars = readOptionalDevVars(join(webRoot, '.dev.vars'))
  if (devVars !== null) {
    assertSafeOriginsFromMap(devVars, 'apps/web/.dev.vars')
  }
}
