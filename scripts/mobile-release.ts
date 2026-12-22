// Builds the signed Android App Bundle for Portofoliu locally and uploads it to Google Play
// (docs/mobile.md). Requires zero Expo / EAS Cloud quota.
//
//   bun scripts/mobile-release.ts check
//   bun scripts/mobile-release.ts keystore        run once on macOS
//   bun scripts/mobile-release.ts build [--test-signing] [--server URL]
//   bun scripts/mobile-release.ts submit [--track internal]
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { serviceAccountAssertion } from './lib/google-play.ts'
import {
  gradleSigning,
  KEY_ALIAS,
  KEYCHAIN_SERVICE,
  keystoreSteps,
  type Step,
} from './lib/upload-key.ts'

const ROOT = resolve(import.meta.dir, '..')
const APP_ID = 'ro.kronstadtsoft.portofoliu'
const MOBILE = join(ROOT, 'mobile')
const KEY_DIR = join(homedir(), '.config', 'portofoliu-mobile')
const KEYSTORE = join(KEY_DIR, 'upload.jks')
const SDK = process.env['ANDROID_HOME'] ?? join(homedir(), 'Library', 'Android', 'sdk')
const AAB = join(
  MOBILE,
  'android',
  'app',
  'build',
  'outputs',
  'bundle',
  'release',
  'app-release.aab',
)

const PASSWORD_ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function randomPassword(
  length: number,
  random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes),
): string {
  const size = PASSWORD_ALPHABET.length
  const limit = 256 - (256 % size)
  let password = ''
  while (password.length < length) {
    for (const byte of random(new Uint8Array(length))) {
      if (byte < limit && password.length < length) {
        password += PASSWORD_ALPHABET.charAt(byte % size)
      }
    }
  }
  return password
}

const PLAY_TRACKS = ['internal', 'alpha', 'beta', 'production'] as const

function checkTrack(track: string): string {
  if (!(PLAY_TRACKS as readonly string[]).includes(track)) {
    throw new Error(`--track takes one of ${PLAY_TRACKS.join(', ')}, not ${track}`)
  }
  return track
}

function pnpmSpec(packageJson: string): string {
  const parsed: unknown = JSON.parse(packageJson)
  const named =
    typeof parsed === 'object' && parsed !== null && 'packageManager' in parsed
      ? (parsed as { packageManager?: unknown }).packageManager
      : undefined
  const match =
    typeof named === 'string'
      ? /^(pnpm@\d+\.\d+\.\d+)(?:\+sha(?:256|512)\.[0-9a-f]+)?$/.exec(named)
      : null
  if (!match?.[1]) {
    throw new Error(`packageManager must be pnpm@<version>, not ${String(named)}`)
  }
  return match[1]
}

const USAGE = `Usage: bun scripts/mobile-release.ts <command>

Commands:
  check                  Print what is ready and what is missing for a local release
  keystore               Create the upload keystore and keep its password in Keychain (once)
  build [--test-signing] [--server URL]
                         Build the signed Android AAB locally via expo prebuild + Gradle
  submit [--track T]     Upload the AAB to Google Play (default internal) as a draft`

class Stop extends Error {}

function stop(message: string): never {
  throw new Stop(message)
}

async function run(command: string[], options: { cwd?: string } & Omit<Step, 'command'> = {}) {
  const proc = Bun.spawn(command, {
    cwd: options.cwd ?? ROOT,
    env: { ...process.env, ...options.env },
    stdin: options.stdin === undefined ? 'ignore' : new TextEncoder().encode(options.stdin),
    stdout: 'inherit',
    stderr: 'inherit',
  })
  const code = await proc.exited
  if (code !== 0) {
    stop(`${command[0]} ${command[1] ?? ''} failed with exit code ${code}`)
  }
}

async function capture(command: string[]): Promise<string | null> {
  const proc = Bun.spawn(command, { stdout: 'pipe', stderr: 'pipe' })
  const out = await new Response(proc.stdout).text()
  return (await proc.exited) === 0 ? out.trim() : null
}

function keychainPassword(): Promise<string | null> {
  return capture([
    'security',
    'find-generic-password',
    '-a',
    'upload',
    '-s',
    KEYCHAIN_SERVICE,
    '-w',
  ])
}

async function javaHome(): Promise<string | null> {
  if (process.env['JAVA_HOME'] && existsSync(process.env['JAVA_HOME'])) {
    return process.env['JAVA_HOME']
  }
  const studio = '/Applications/Android Studio.app/Contents/jbr/Contents/Home'
  if (existsSync(join(studio, 'bin', 'java'))) {
    return studio
  }
  const out = await capture(['/usr/libexec/java_home'])
  return out && existsSync(out) ? out : null
}

async function appVersion(): Promise<{ version: string; code: number }> {
  const config: unknown = JSON.parse(await readFile(join(MOBILE, 'app.json'), 'utf8'))
  const expo =
    typeof config === 'object' && config !== null && 'expo' in config ? config.expo : null
  const version =
    typeof expo === 'object' && expo !== null && 'version' in expo ? String(expo.version) : '0.0.0'
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number)
  return { version, code: major * 10_000 + minor * 100 + patch }
}

interface CheckItem {
  name: string
  ok: boolean
  detail: string
}

async function checks(): Promise<CheckItem[]> {
  const home = await javaHome()
  const { version, code } = await appVersion()
  const serviceAccount = process.env['GOOGLE_PLAY_SERVICE_ACCOUNT_JSON']
  return [
    { name: 'Java (JDK 17+)', ok: home !== null, detail: home ?? 'set JAVA_HOME' },
    { name: 'Android SDK', ok: existsSync(SDK), detail: SDK },
    {
      name: 'Upload keystore',
      ok: existsSync(KEYSTORE),
      detail: existsSync(KEYSTORE) ? KEYSTORE : 'run: bun scripts/mobile-release.ts keystore',
    },
    {
      name: 'Keystore password in Keychain',
      ok: (await keychainPassword()) !== null,
      detail: KEYCHAIN_SERVICE,
    },
    { name: 'Version', ok: true, detail: `${version}, version code ${code} (mobile/app.json)` },
    {
      name: 'Google Play service account key',
      ok: Boolean(serviceAccount) && existsSync(serviceAccount ?? ''),
      detail: serviceAccount ?? 'set GOOGLE_PLAY_SERVICE_ACCOUNT_JSON to the JSON key path',
    },
    { name: 'Built bundle', ok: existsSync(AAB), detail: existsSync(AAB) ? AAB : 'run: build' },
  ]
}

async function check(): Promise<void> {
  for (const item of await checks()) {
    console.log(`${item.ok ? 'ok     ' : 'MISSING'}  ${item.name}: ${item.detail}`)
  }
}

async function keystore(): Promise<void> {
  if (existsSync(KEYSTORE)) {
    stop(`${KEYSTORE} exists already. Do not replace the upload key.`)
  }
  await mkdir(KEY_DIR, { recursive: true, mode: 0o700 })
  const password = randomPassword(24)
  const [keychain, keytool] = keystoreSteps(password, KEYSTORE)
  await run(keychain.command, keychain)
  if ((await keychainPassword()) !== password) {
    stop(`Keychain did not keep the password (${KEYCHAIN_SERVICE}). No keystore was made.`)
  }
  await run(keytool.command, keytool)
  await run(['chmod', '600', KEYSTORE])
  console.log(`Created ${KEYSTORE}. Back it up along with Keychain item ${KEYCHAIN_SERVICE}.`)
}

async function build(testSigning: boolean, server: string | undefined): Promise<void> {
  const home = await javaHome()
  if (!home) {
    stop('No JDK found. Install JDK 17+ or set JAVA_HOME.')
  }
  let signing: ReturnType<typeof gradleSigning>
  if (testSigning) {
    const throwaway = process.env['PORTOFOLIU_TEST_KEYSTORE']
    if (!throwaway || !existsSync(throwaway)) {
      stop(
        '--test-signing needs PORTOFOLIU_TEST_KEYSTORE (alias throwaway, password throwaway-test).',
      )
    }
    signing = gradleSigning({ file: throwaway, alias: 'throwaway', password: 'throwaway-test' })
  } else {
    const password = await keychainPassword()
    if (!existsSync(KEYSTORE) || !password) {
      stop('Upload keystore not set up. Run: bun scripts/mobile-release.ts keystore')
    }
    signing = gradleSigning({ file: KEYSTORE, alias: KEY_ALIAS, password })
  }
  const env: Record<string, string> = { JAVA_HOME: home, ANDROID_HOME: SDK }
  if (server) {
    env['EXPO_PUBLIC_API_ORIGIN'] = server
  }
  const pnpm = pnpmSpec(await readFile(join(MOBILE, 'package.json'), 'utf8'))
  await run(['npx', '-y', pnpm, 'install', '--frozen-lockfile'], { cwd: MOBILE })
  await run(['npx', '-y', 'expo', 'prebuild', '--platform', 'android', '--no-install', '--clean'], {
    cwd: MOBILE,
    env,
  })
  await run(['./gradlew', ':app:bundleRelease', '--no-daemon', ...signing.arguments], {
    cwd: join(MOBILE, 'android'),
    env: { ...env, ...signing.env },
  })
  const { size } = await stat(AAB)
  console.log(`${AAB}\n${(size / 1024 / 1024).toFixed(1)} MB`)
}

async function googleJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text()
  if (!response.ok) {
    stop(`Google answered ${response.status}: ${text.slice(0, 400)}`)
  }
  const parsed: unknown = text ? JSON.parse(text) : {}
  return typeof parsed === 'object' && parsed !== null
    ? Object.fromEntries(Object.entries(parsed))
    : {}
}

async function submit(track: string): Promise<void> {
  const path = process.env['GOOGLE_PLAY_SERVICE_ACCOUNT_JSON']
  if (!path || !existsSync(path)) {
    stop(
      'Set GOOGLE_PLAY_SERVICE_ACCOUNT_JSON to your Google Play service account JSON key path (outside this repo).',
    )
  }
  if (!existsSync(AAB)) {
    stop('No bundle found. Run: bun scripts/mobile-release.ts build')
  }
  const account: unknown = JSON.parse(await readFile(path, 'utf8'))
  if (
    typeof account !== 'object' ||
    account === null ||
    !('client_email' in account) ||
    !('private_key' in account)
  ) {
    stop('The service account file is missing client_email or private_key.')
  }
  const tokenAnswer = await googleJson(
    await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: serviceAccountAssertion({
          client_email: String(account.client_email),
          private_key: String(account.private_key),
        }),
      }),
    }),
  )
  const auth = { Authorization: `Bearer ${String(tokenAnswer['access_token'])}` }
  const api = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${APP_ID}`
  const edit = await googleJson(await fetch(`${api}/edits`, { method: 'POST', headers: auth }))
  const editId = String(edit['id'])
  const bundle = await googleJson(
    await fetch(
      `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${APP_ID}/edits/${editId}/bundles?uploadType=media`,
      {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/octet-stream' },
        body: Bun.file(AAB),
      },
    ),
  )
  const { version } = await appVersion()
  await googleJson(
    await fetch(`${api}/edits/${editId}/tracks/${track}`, {
      method: 'PUT',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        track,
        releases: [
          { name: version, status: 'draft', versionCodes: [String(bundle['versionCode'])] },
        ],
      }),
    }),
  )
  await googleJson(await fetch(`${api}/edits/${editId}:commit`, { method: 'POST', headers: auth }))
  console.log(
    `Uploaded version code ${String(bundle['versionCode'])} to track ${track} as a draft.`,
  )
}

function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: {
      'test-signing': { type: 'boolean', default: false },
      track: { type: 'string', default: 'internal' },
      server: { type: 'string' },
    },
  })
  switch (positionals[0]) {
    case 'check':
      return check()
    case 'keystore':
      return keystore()
    case 'build':
      return build(values['test-signing'] ?? false, values.server)
    case 'submit':
      return submit(checkTrack(values.track ?? 'internal'))
    default:
      console.log(USAGE)
      return Promise.resolve()
  }
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    if (error instanceof Stop) {
      console.error(`\nStopped: ${error.message}`)
      process.exitCode = 1
    } else {
      throw error
    }
  }
}

export { checkTrack, PLAY_TRACKS, pnpmSpec, randomPassword }
