import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'


export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`users\` ADD \`_verified\` integer;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`_verificationtoken\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`status\` text DEFAULT 'pending' NOT NULL;`)

  await db.run(sql`UPDATE \`users\` SET \`status\` = 'approved', \`_verified\` = 1;`)

  await db.run(sql`CREATE INDEX \`users_status_idx\` ON \`users\` (\`status\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX \`users_status_idx\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`status\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`_verificationtoken\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`_verified\`;`)
}
