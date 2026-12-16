import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`prices\` ADD \`checked_at\` text;`)
  await db.run(sql`UPDATE \`prices\` SET \`checked_at\` = \`updated_at\` WHERE \`checked_at\` IS NULL;`)
  await db.run(sql`ALTER TABLE \`fx_rates\` ADD \`checked_at\` text;`)
  await db.run(
    sql`UPDATE \`fx_rates\` SET \`checked_at\` = COALESCE(\`observed_at\`, \`updated_at\`) WHERE \`checked_at\` IS NULL;`,
  )
  await db.run(sql`DROP INDEX IF EXISTS \`fx_rates_observed_at_idx\`;`)
  await db.run(sql`ALTER TABLE \`fx_rates\` DROP COLUMN \`observed_at\`;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`fx_rates\` ADD \`observed_at\` text;`)
  await db.run(sql`UPDATE \`fx_rates\` SET \`observed_at\` = \`checked_at\`;`)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`fx_rates_observed_at_idx\` ON \`fx_rates\` (\`observed_at\`);`,
  )
  await db.run(sql`ALTER TABLE \`fx_rates\` DROP COLUMN \`checked_at\`;`)
  await db.run(sql`ALTER TABLE \`prices\` DROP COLUMN \`checked_at\`;`)
}
