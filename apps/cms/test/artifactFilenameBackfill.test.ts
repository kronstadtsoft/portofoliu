import { DatabaseSync } from 'node:sqlite'
import type { MigrateUpArgs } from '@payloadcms/db-d1-sqlite'
import { describe, expect, it } from 'vitest'
import { up } from '../src/migrations/20261218_105445_artifact_original_filename_backfill'

// The migration's statements hold no parameters, so their text is the joined string chunks.
const textOf = (query: { queryChunks: unknown[] }): string =>
  query.queryChunks.map((chunk) => (chunk as { value: string[] }).value.join('')).join('')

describe('the original-filename backfill', () => {
  it('gives every artifact without an original name its stored name, and leaves the rest', async () => {
    const db = new DatabaseSync(':memory:')
    db.exec(
      'CREATE TABLE artifacts (id integer PRIMARY KEY, filename text, original_filename text)',
    )
    db.exec(`INSERT INTO artifacts VALUES (1, 'a1b2.pdf', NULL), (2, 'c3d4.pdf', 'Statement.pdf')`)

    await up({
      db: { run: (query: { queryChunks: unknown[] }) => db.exec(textOf(query)) },
    } as unknown as MigrateUpArgs)

    expect(db.prepare('SELECT id, original_filename FROM artifacts ORDER BY id').all()).toEqual([
      { id: 1, original_filename: 'a1b2.pdf' },
      { id: 2, original_filename: 'Statement.pdf' },
    ])
  })
})
