import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`market_history\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`series\` text NOT NULL,
  	\`days\` text NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`market_history_series_idx\` ON \`market_history\` (\`series\`);`)
  await db.run(sql`CREATE INDEX \`market_history_updated_at_idx\` ON \`market_history\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`market_history_created_at_idx\` ON \`market_history\` (\`created_at\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`market_history\`;`)
}
