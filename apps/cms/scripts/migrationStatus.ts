import { readdirSync } from 'node:fs'

const ESC = String.fromCodePoint(27)
const ANSI = new RegExp(`${ESC}\\[[0-9;]*m`, 'gu')

const MIGRATION_FILE = /^(\d{8}_\d{6}_[\w-]+)\.ts$/u

/** Every migration the deploy would apply, named as `payload_migrations` records them. */
const migrationNames = (directory: string): readonly string[] =>
  readdirSync(directory).flatMap((file) => {
    const name = MIGRATION_FILE.exec(file)?.[1]
    return name === undefined ? [] : [name]
  })

/** The names `migrate:status` reports as run. */
const ranMigrations = (table: string): ReadonlySet<string> =>
  new Set(
    table
      .replaceAll(ANSI, '')
      .split('\n')
      .flatMap((line) => {
        const cells = line.split('│').map((cell) => cell.trim())
        const [, name] = cells
        return cells.length > 3 && cells.at(-2) === 'Yes' && name !== undefined ? [name] : []
      }),
  )

/**
 * Whether the remote D1 needs a backup before migrating. Only a status that names every
 * migration file as run lets the backup be skipped: a status that cannot be read, or that
 * leaves out a file, counts as pending.
 */
const needsBackup = (table: string, known: readonly string[]): boolean => {
  const ran = ranMigrations(table)
  return known.length === 0 || known.some((name) => !ran.has(name))
}

export { migrationNames, needsBackup }
