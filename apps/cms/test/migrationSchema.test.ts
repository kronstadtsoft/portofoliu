import { readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { MigrateUpArgs } from '@payloadcms/db-d1-sqlite'
import { beforeAll, describe, expect, it } from 'vitest'

interface Query {
  readonly queryChunks: readonly unknown[]
}

const literal = (value: unknown): string =>
  typeof value === 'number' ? String(value) : `'${String(value).replaceAll("'", "''")}'`

/** A statement's text, with its few parameters written into it. */
const textOf = ({ queryChunks }: Query): string =>
  queryChunks
    .map((chunk) => {
      const text = (chunk as { value?: unknown }).value
      return Array.isArray(text) ? text.join('') : literal(chunk)
    })
    .join('')

const FOLDER = new URL('../src/migrations/', import.meta.url)

const FILES = readdirSync(FOLDER)
  .filter((file) => /^\d.*\.ts$/u.test(file))
  .sort()

// By a computed path, because the generated migrations do not pass this package's type checks.
const migrationIn = (file: string): Promise<{ up: (args: MigrateUpArgs) => Promise<void> }> =>
  import(new URL(file, FOLDER).href)

const LINKS = '20261224_172500_calendar_links_owner'

describe('the schema that every migration together makes', () => {
  // As D1 does, and as an early migration relies on.
  const db = new DatabaseSync(':memory:', { enableDoubleQuotedStringLiterals: true })

  const migrate = async (wanted: (file: string) => boolean): Promise<void> => {
    const run = (query: Query) => {
      const rows = db.prepare(textOf(query)).all()
      return Promise.resolve({ rows, results: rows })
    }
    for (const file of FILES.filter(wanted)) {
      const { up } = await migrationIn(file)
      await up({
        db: { run, all: (query: Query) => db.prepare(textOf(query)).all() },
        payload: { find: () => Promise.resolve({ docs: [] }) },
      } as unknown as MigrateUpArgs)
    }
  }

  beforeAll(async () => {
    await migrate((file) => file < LINKS)
    db.exec(`INSERT INTO users (id, email) VALUES (1, 'a@example.com')`)
    db.exec(`INSERT INTO calendar_links (id, owner_id, token_hash) VALUES (5, 1, 'hash')`)
    await migrate((file) => file >= LINKS)
  })

  it('lets every reference that is cleared on delete be empty', () => {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
    const stuck = tables.flatMap(({ name }) => {
      const cleared = new Set(
        db
          .prepare(`PRAGMA foreign_key_list("${String(name)}")`)
          .all()
          .filter((key) => key['on_delete'] === 'SET NULL')
          .map((key) => key['from']),
      )
      return db
        .prepare(`PRAGMA table_info("${String(name)}")`)
        .all()
        .filter((column) => column['notnull'] === 1 && cleared.has(column['name']))
        .map((column) => `${String(name)}.${String(column['name'])}`)
    })
    expect(tables.length).toBeGreaterThan(20)
    expect(stuck).toEqual([])
  })

  it('finishes the rebuild of calendar links after it stopped before the rename', async () => {
    db.exec('ALTER TABLE calendar_links RENAME TO calendar_links_new')
    await migrate((file) => file.startsWith(LINKS))
    expect(db.prepare('SELECT count(*) AS links FROM calendar_links').get()).toEqual({ links: 1 })
  })

  it('keeps the calendar links that were there, one to a member', () => {
    expect(db.prepare('SELECT id, owner_id, token_hash FROM calendar_links').all()).toEqual([
      { id: 5, owner_id: 1, token_hash: 'hash' },
    ])
    expect(() => {
      db.exec(`INSERT INTO calendar_links (owner_id, token_hash) VALUES (1, 'other')`)
    }).toThrow('UNIQUE')
  })
})
