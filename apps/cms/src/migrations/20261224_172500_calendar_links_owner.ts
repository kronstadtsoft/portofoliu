import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

const copyLinks = async (db: MigrateUpArgs['db']): Promise<void> => {
  await db.run(sql`DROP TABLE IF EXISTS \`calendar_links_new\`;`)
  await db.run(sql`CREATE TABLE \`calendar_links_new\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer,
  	\`token_hash\` text NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(
    sql`INSERT INTO \`calendar_links_new\` (\`id\`, \`owner_id\`, \`token_hash\`, \`updated_at\`, \`created_at\`) SELECT \`id\`, \`owner_id\`, \`token_hash\`, \`updated_at\`, \`created_at\` FROM \`calendar_links\`;`,
  )
}

// The owner column was declared NOT NULL, which its own ON DELETE SET NULL would violate. SQLite
// cannot drop the constraint, so the table is written again without it. D1 runs no
// migration in a transaction, so a run that stopped part-way must be able to finish.
export async function up({ db }: MigrateUpArgs): Promise<void> {
  const old = await db.all(
    sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'calendar_links';`,
  )
  // Without the old table an earlier run stopped just before the rename, and the copy is all
  // there is.
  if (old.length > 0) {
    await copyLinks(db)
    await db.run(sql`DROP TABLE \`calendar_links\`;`)
  }
  await db.run(sql`ALTER TABLE \`calendar_links_new\` RENAME TO \`calendar_links\`;`)
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS \`calendar_links_owner_idx\` ON \`calendar_links\` (\`owner_id\`);`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS \`calendar_links_token_hash_idx\` ON \`calendar_links\` (\`token_hash\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`calendar_links_updated_at_idx\` ON \`calendar_links\` (\`updated_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`calendar_links_created_at_idx\` ON \`calendar_links\` (\`created_at\`);`,
  )
}

/** Nothing to take back: the table holds what it held, with one constraint less. */
export function down(_args: MigrateDownArgs): Promise<void> {
  return Promise.resolve()
}
