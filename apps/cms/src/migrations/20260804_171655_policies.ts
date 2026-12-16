import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

type Db = MigrateUpArgs['db']

type Statement = Parameters<Db['run']>[0]

const DUPLICATE_COLUMN = 'duplicate column name'

const addColumn = async (db: Db, statement: Statement): Promise<void> => {
  try {
    await db.run(statement)
  } catch (error) {
    if (!String(error).includes(DUPLICATE_COLUMN)) {
      throw error
    }
  }
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`policies\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer,
  	\`title\` text NOT NULL,
  	\`body\` text,
  	\`status\` text DEFAULT 'draft' NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`policies_owner_idx\` ON \`policies\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`policies_status_idx\` ON \`policies\` (\`status\`);`)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`policies_updated_at_idx\` ON \`policies\` (\`updated_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`policies_created_at_idx\` ON \`policies\` (\`created_at\`);`,
  )
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`_policies_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_owner_id\` integer,
  	\`version_title\` text NOT NULL,
  	\`version_body\` text,
  	\`version_status\` text DEFAULT 'draft' NOT NULL,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`policies\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_policies_v_parent_idx\` ON \`_policies_v\` (\`parent_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_policies_v_version_version_owner_idx\` ON \`_policies_v\` (\`version_owner_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_policies_v_version_version_status_idx\` ON \`_policies_v\` (\`version_status\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_policies_v_version_version_updated_at_idx\` ON \`_policies_v\` (\`version_updated_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_policies_v_version_version_created_at_idx\` ON \`_policies_v\` (\`version_created_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_policies_v_created_at_idx\` ON \`_policies_v\` (\`created_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_policies_v_updated_at_idx\` ON \`_policies_v\` (\`updated_at\`);`,
  )
  await addColumn(
    db,
    sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`policies_id\` integer REFERENCES policies(id);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_policies_id_idx\` ON \`payload_locked_documents_rels\` (\`policies_id\`);`,
  )
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('irreversible: restore from the pre-migration export instead')
}
