import { describe, expect, test } from 'bun:test'
import { gradleSigning, KEY_ALIAS, keystoreSteps, STORE_PASSWORD_ENV } from './lib/upload-key.ts'
import { checkTrack, pnpmSpec, randomPassword } from './mobile-release.ts'

describe('mobile release signing helpers', () => {
  test('never passes keystore passwords as command arguments', () => {
    const secret = 'AbCdEf123456GhIjKl789012'
    const [keychain, keytool] = keystoreSteps(secret, '/tmp/upload.jks')
    expect(keychain.command.join(' ')).not.toContain(secret)
    expect(keychain.stdin).toContain(secret)
    expect(keytool.command.join(' ')).not.toContain(secret)
    expect(keytool.env?.[STORE_PASSWORD_ENV]).toBe(secret)

    const gradle = gradleSigning({ file: '/tmp/upload.jks', alias: KEY_ALIAS, password: secret })
    expect(gradle.arguments.join(' ')).not.toContain(secret)
    expect(gradle.env['ORG_GRADLE_PROJECT_PORTOFOLIU_UPLOAD_STORE_PASSWORD']).toBe(secret)
    expect(gradle.env['ORG_GRADLE_PROJECT_PORTOFOLIU_UPLOAD_KEY_PASSWORD']).toBe(secret)
  })

  test('validates tracks and pnpm packageManager spec', () => {
    expect(checkTrack('internal')).toBe('internal')
    expect(() => checkTrack('unknown')).toThrow()
    expect(pnpmSpec(JSON.stringify({ packageManager: 'pnpm@11.18.0' }))).toBe('pnpm@11.18.0')
    expect(() => pnpmSpec(JSON.stringify({ packageManager: 'npm@10.0.0' }))).toThrow()
    expect(randomPassword(24)).toMatch(/^[A-Za-z0-9]{24}$/)
  })
})
