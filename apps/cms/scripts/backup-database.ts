import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { PRICES_ORIGIN } from '@portfolio/shared'

const ESC = String.fromCodePoint(27)
const ANSI = new RegExp(`${ESC}\\[[0-9;]*m`, 'gu')

const cmsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const capture = (command: string, args: readonly string[], env: NodeJS.ProcessEnv): string =>
  execFileSync(command, args, {
    cwd: cmsRoot,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  })

const hasPendingMigration = (table: string): boolean =>
  table
    .replaceAll(ANSI, '')
    .split('\n')
    .some((line) => {
      const cells = line.split('│').map((cell) => cell.trim())

      return cells.length > 3 && cells.at(-2) === 'No'
    })

const credential = (name: string): string => {
  const fromEnv = process.env[name]

  if (fromEnv !== undefined && fromEnv.trim() !== '') {
    return fromEnv.trim()
  }

  const file = path.join(cmsRoot, '.admin-credentials.local')
  const line = readFileSync(file, 'utf8')
    .split('\n')
    .find((candidate) => candidate.startsWith(`${name}=`))

  if (line === undefined) {
    throw new Error(`${name} is neither in the environment nor in ${file}`)
  }

  return line.slice(name.length + 1).trim()
}

const status = capture('pnpm', ['run', 'payload', 'migrate:status'], {
  CLOUDFLARE_ENV: 'remote',
  NODE_ENV: 'production',
  PAYLOAD_SECRET: 'ignore',
})

console.log(status)

if (!hasPendingMigration(status)) {
  console.log('No pending migration against the remote D1 — skipping the export.')
  process.exit(0)
}

const origin = process.env['PRICES_ORIGIN']?.trim() || PRICES_ORIGIN

console.log(`Asking ${origin} for a pre-migration backup…`)

const response = await fetch(`${origin}/backup`, {
  method: 'POST',
  headers: { 'x-refresh-token': credential('REFRESH_TOKEN') },
})
const body = (await response.json()) as Record<string, unknown>

if (!response.ok) {
  console.error(`The backup endpoint answered ${response.status}: ${JSON.stringify(body)}`)
  process.exit(1)
}

console.log(`Backed up the remote D1 to r2://portfolio-backups/${String(body['key'])}`)
console.log(`Retention after this run: ${JSON.stringify(body['retention'])}`)
