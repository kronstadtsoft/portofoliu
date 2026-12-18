import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`split_decisions\` text;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` ADD \`version_split_decisions\` text;`)
  await db.run(sql`ALTER TABLE \`prices\` ADD \`split_at\` text;`)
  await db.run(sql`ALTER TABLE \`prices\` ADD \`split_ratio\` numeric;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`split_decisions\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_split_decisions\`;`)
  await db.run(sql`ALTER TABLE \`prices\` DROP COLUMN \`split_at\`;`)
  await db.run(sql`ALTER TABLE \`prices\` DROP COLUMN \`split_ratio\`;`)
}
