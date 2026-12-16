import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WEB_ROOT } from './paths'

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/

function readDevVars(): ReadonlyMap<string, string> {
  const path = join(WEB_ROOT, '.dev.vars')
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    throw new Error(
      `The e2e suite needs ${path}. It carries CMS_DEV_URL, DEV_LOGIN_EMAIL and ` +
        'DEV_LOGIN_PASSWORD; see apps/web/README.md.',
      { cause: error },
    )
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

let cached: ReadonlyMap<string, string> | null = null

function optionalDevVar(name: string): string {
  cached ??= readDevVars()
  return cached.get(name) ?? ''
}

function devVar(name: string): string {
  const value = optionalDevVar(name)
  if (value === '') {
    throw new Error(`${name} is missing from apps/web/.dev.vars — the e2e suite cannot run.`)
  }
  return value
}

export function cmsOrigin(): string {
  return devVar('CMS_DEV_URL').replace(/\/+$/, '')
}

export function frontDoorSecret(): string {
  return devVar('SIGNUP_SECRET')
}

export function ownerPassword(): string {
  return devVar('DEV_LOGIN_PASSWORD')
}

export function turnstileSiteKey(): string {
  return optionalDevVar('TURNSTILE_SITE_KEY')
}

export function mcpOrigin(): string {
  return optionalDevVar('MCP_DEV_URL').replace(/\/+$/, '')
}
