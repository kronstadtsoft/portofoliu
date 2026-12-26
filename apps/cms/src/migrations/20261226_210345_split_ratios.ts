import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`split_ratios\` text;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` ADD \`version_split_ratios\` text;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`split_ratios\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_split_ratios\`;`)
}
