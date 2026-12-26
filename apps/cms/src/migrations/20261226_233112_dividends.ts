import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`dividend_skipped\` text;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` ADD \`version_dividend_skipped\` text;`)
  await db.run(sql`ALTER TABLE \`prices\` ADD \`dividend_day\` text;`)
  await db.run(sql`ALTER TABLE \`prices\` ADD \`dividend_amount\` numeric;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`dividend_skipped\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_dividend_skipped\`;`)
  await db.run(sql`ALTER TABLE \`prices\` DROP COLUMN \`dividend_day\`;`)
  await db.run(sql`ALTER TABLE \`prices\` DROP COLUMN \`dividend_amount\`;`)
}
