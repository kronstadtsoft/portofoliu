import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

// The owner may be empty, unlike what Payload generates: the reference clears it on delete.
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`two_step\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer,
  	\`confirmed_at\` text,
  	\`secret\` text NOT NULL,
  	\`recovery_codes\` text,
  	\`last_step\` numeric DEFAULT 0 NOT NULL,
  	\`recovered_session\` text,
  	\`attempts\` numeric DEFAULT 0 NOT NULL,
  	\`window_started_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`two_step_owner_idx\` ON \`two_step\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`two_step_updated_at_idx\` ON \`two_step\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`two_step_created_at_idx\` ON \`two_step\` (\`created_at\`);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`two_step\`;`)
}
