import { describe, expect, it } from 'vitest'
import { migrationNames, needsBackup } from '../scripts/migrationStatus'

const ESC = String.fromCodePoint(27)

const green = (text: string): string => `${ESC}[32m${text}${ESC}[0m`

const row = (name: string, ran: 'Yes' | 'No'): string =>
  `│${ESC}[37m ${ESC}[0m${green(name)} │${ESC}[37m ${ESC}[0m${green('    1')} │${ESC}[37m ${ESC}[0m${green(ran)} │`

const statusOf = (...rows: readonly string[]): string =>
  [
    '┌──────────────────────┬───────┬─────┐',
    '│ Name                 │ Batch │ Ran │',
    '├──────────────────────┼───────┼─────┤',
    ...rows,
    '└──────────────────────┴───────┴─────┘',
  ].join('\n')

const FIRST = '20261216_233052_drop_login_lock'

const SECOND = '20261218_121016_user_settings_time_zone'

const KNOWN = [FIRST, SECOND]

describe('needsBackup', () => {
  it('skips the backup only when every migration file is listed as run', () => {
    expect(needsBackup(statusOf(row(FIRST, 'Yes'), row(SECOND, 'Yes')), KNOWN)).toBe(false)
  })

  it('takes one when a migration is pending', () => {
    expect(needsBackup(statusOf(row(FIRST, 'Yes'), row(SECOND, 'No')), KNOWN)).toBe(true)
  })

  it('takes one when the status lists no migration at all', () => {
    expect(needsBackup('', KNOWN)).toBe(true)
    expect(needsBackup('Error: could not reach the database', KNOWN)).toBe(true)
    expect(needsBackup(statusOf(), KNOWN)).toBe(true)
  })

  it('takes one when a migration file is missing from the status', () => {
    expect(needsBackup(statusOf(row(FIRST, 'Yes')), KNOWN)).toBe(true)
  })

  it('takes one when no migration file was found', () => {
    expect(needsBackup(statusOf(row(FIRST, 'Yes')), [])).toBe(true)
  })
})

describe('migrationNames', () => {
  it('names each migration file and nothing else in the directory', () => {
    const names = migrationNames('src/migrations')

    expect(names).toContain('20261218_121016_user_settings_time_zone')
    expect(names).not.toContain('index')
    expect(names.every((name) => /^\d{8}_\d{6}_/u.test(name))).toBe(true)
  })
})
