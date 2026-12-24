import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

// The owner column was declared NOT NULL, which its own ON DELETE SET NULL would violate. SQLite
// cannot drop the constraint, so the table is written again without it. One batch, because D1
// carries a batch out whole or not at all: a link ended while this runs must stay ended, and no
// request may find the table missing.
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.batch([
    db.run(sql`CREATE TABLE \`calendar_links_new\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer,
  	\`token_hash\` text NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `),
    db.run(sql`INSERT INTO \`calendar_links_new\` (\`id\`, \`owner_id\`, \`token_hash\`, \`updated_at\`, \`created_at\`) SELECT \`id\`, \`owner_id\`, \`token_hash\`, \`updated_at\`, \`created_at\` FROM \`calendar_links\`;`),
    db.run(sql`DROP TABLE \`calendar_links\`;`),
    db.run(sql`ALTER TABLE \`calendar_links_new\` RENAME TO \`calendar_links\`;`),
    db.run(sql`CREATE UNIQUE INDEX \`calendar_links_owner_idx\` ON \`calendar_links\` (\`owner_id\`);`),
    db.run(sql`CREATE UNIQUE INDEX \`calendar_links_token_hash_idx\` ON \`calendar_links\` (\`token_hash\`);`),
    db.run(sql`CREATE INDEX \`calendar_links_updated_at_idx\` ON \`calendar_links\` (\`updated_at\`);`),
    db.run(sql`CREATE INDEX \`calendar_links_created_at_idx\` ON \`calendar_links\` (\`created_at\`);`),
  ])
}

/** Nothing to take back: the table holds what it held, with one constraint less. */
export function down(_args: MigrateDownArgs): Promise<void> {
  return Promise.resolve()
}
