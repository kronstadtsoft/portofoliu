import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

interface BoundStatement {
  readonly all: () => Promise<{ results: Record<string, unknown>[] }>
}

/**
 * An in-memory SQLite database that answers as a D1 binding, so Payload's own D1 adapter and the
 * committed migrations run on it unchanged.
 */
const sqliteD1 = (): { readonly binding: D1Database; readonly sqlite: DatabaseSync } => {
  // D1 reads an unknown double-quoted name as a string, and an old migration relies on it.
  const sqlite = new DatabaseSync(':memory:', { enableDoubleQuotedStringLiterals: true })

  const statement = (query: string, values: readonly SQLInputValue[] = []) => {
    const answer = () => {
      const results = sqlite.prepare(query).all(...values) as Record<string, unknown>[]
      const written = sqlite
        .prepare('SELECT changes() AS changes, last_insert_rowid() AS last_row_id')
        .get() as { changes: number; last_row_id: number }
      return Promise.resolve({
        meta: { ...written, rows_written: written.changes },
        results,
        success: true,
      })
    }
    return {
      all: answer,
      bind: (...bound: SQLInputValue[]) => statement(query, bound),
      raw: () => {
        const prepared = sqlite.prepare(query)
        prepared.setReturnArrays(true)
        return Promise.resolve(prepared.all(...values))
      },
      run: answer,
    }
  }

  const binding = {
    batch: async (statements: readonly BoundStatement[]) => {
      const answers: unknown[] = []
      sqlite.exec('SAVEPOINT batch')
      try {
        for (const each of statements) {
          answers.push(await each.all())
        }
        sqlite.exec('RELEASE batch')
        return answers
      } catch (error) {
        sqlite.exec('ROLLBACK TO batch')
        sqlite.exec('RELEASE batch')
        throw error
      }
    },
    prepare: (query: string) => statement(query),
  }

  return { binding: binding as unknown as D1Database, sqlite }
}

export { sqliteD1 }
