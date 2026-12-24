import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`user_settings\` ADD \`calendar_feed_hash\` text;`)
  await db.run(sql`ALTER TABLE \`user_settings\` ADD \`calendar_feed_since\` text;`)
  await db.run(sql`CREATE UNIQUE INDEX \`user_settings_calendar_feed_hash_idx\` ON \`user_settings\` (\`calendar_feed_hash\`);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX \`user_settings_calendar_feed_hash_idx\`;`)
  await db.run(sql`ALTER TABLE \`user_settings\` DROP COLUMN \`calendar_feed_hash\`;`)
  await db.run(sql`ALTER TABLE \`user_settings\` DROP COLUMN \`calendar_feed_since\`;`)
}
