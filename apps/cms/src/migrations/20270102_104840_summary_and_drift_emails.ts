import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`user_settings\` ADD \`drift_email\` integer DEFAULT false;`)
  await db.run(sql`ALTER TABLE \`user_settings\` ADD \`summary_email\` text;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`user_settings\` DROP COLUMN \`drift_email\`;`)
  await db.run(sql`ALTER TABLE \`user_settings\` DROP COLUMN \`summary_email\`;`)
}
