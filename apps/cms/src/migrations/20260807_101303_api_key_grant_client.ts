import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

type Db = MigrateUpArgs['db']

type Statement = Parameters<Db['run']>[0]

const DUPLICATE_COLUMN = 'duplicate column name'

const MAX_CAUSE_DEPTH = 6

const blamesDuplicateColumn = (error: unknown): boolean => {
  let link: unknown = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && link !== null && link !== undefined; depth += 1) {
    if (String(link).includes(DUPLICATE_COLUMN)) {
      return true
    }
    link = (link as { cause?: unknown }).cause
  }
  return false
}

const addColumn = async (db: Db, statement: Statement): Promise<void> => {
  try {
    await db.run(statement)
  } catch (error) {
    if (!blamesDuplicateColumn(error)) {
      throw error
    }
  }
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await addColumn(db, sql`ALTER TABLE \`api_keys\` ADD \`grant_client\` text;`)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`api_keys_grant_client_idx\` ON \`api_keys\` (\`grant_client\`);`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX IF EXISTS \`api_keys_grant_client_idx\`;`)
  await db.run(sql`ALTER TABLE \`api_keys\` DROP COLUMN \`grant_client\`;`)
}
