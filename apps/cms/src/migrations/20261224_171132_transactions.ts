import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`transactions\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`request_id\` text,
  	\`owner_id\` integer NOT NULL,
  	\`holding_id\` integer NOT NULL,
  	\`type\` text NOT NULL,
  	\`date\` text NOT NULL,
  	\`quantity\` numeric,
  	\`amount\` numeric NOT NULL,
  	\`currency\` text NOT NULL,
  	\`changes_holding\` integer DEFAULT true,
  	\`notes\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`holding_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`transactions_owner_idx\` ON \`transactions\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_holding_idx\` ON \`transactions\` (\`holding_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_date_idx\` ON \`transactions\` (\`date\`);`)
  await db.run(sql`CREATE INDEX \`transactions_updated_at_idx\` ON \`transactions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`transactions_created_at_idx\` ON \`transactions\` (\`created_at\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`owner_requestId_5_idx\` ON \`transactions\` (\`owner_id\`,\`request_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`transactions\`;`)
}
