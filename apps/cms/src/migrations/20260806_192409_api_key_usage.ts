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
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`api_key_usage\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer,
  	\`api_key_id\` integer,
  	\`day\` text NOT NULL,
  	\`operations\` numeric DEFAULT 0 NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`api_key_id\`) REFERENCES \`api_keys\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`api_key_usage_owner_idx\` ON \`api_key_usage\` (\`owner_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`api_key_usage_api_key_idx\` ON \`api_key_usage\` (\`api_key_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`api_key_usage_day_idx\` ON \`api_key_usage\` (\`day\`);`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS \`api_key_usage_key_day_idx\` ON \`api_key_usage\` (\`api_key_id\`, \`day\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`api_key_usage_updated_at_idx\` ON \`api_key_usage\` (\`updated_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`api_key_usage_created_at_idx\` ON \`api_key_usage\` (\`created_at\`);`,
  )
  await addColumn(db, sql`ALTER TABLE \`users\` ADD \`plan\` text DEFAULT 'free' NOT NULL;`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`users_plan_idx\` ON \`users\` (\`plan\`);`)
  await addColumn(
    db,
    sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`api_key_usage_id\` integer REFERENCES api_key_usage(id);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_api_key_usage_id_idx\` ON \`payload_locked_documents_rels\` (\`api_key_usage_id\`);`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX IF EXISTS \`payload_locked_documents_rels_api_key_usage_id_idx\`;`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` DROP COLUMN \`api_key_usage_id\`;`)
  await db.run(sql`DROP INDEX IF EXISTS \`users_plan_idx\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`plan\`;`)
  await db.run(sql`DROP TABLE IF EXISTS \`api_key_usage\`;`)
}
