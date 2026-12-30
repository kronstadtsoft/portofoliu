import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`sectors\` text;`)
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`countries\` text;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` ADD \`version_sectors\` text;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` ADD \`version_countries\` text;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`sectors\`;`)
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`countries\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_sectors\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_countries\`;`)
}
