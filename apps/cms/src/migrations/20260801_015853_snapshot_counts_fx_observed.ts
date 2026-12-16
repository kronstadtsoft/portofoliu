import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`snapshots\` ADD \`valued_count\` numeric;`)
  await db.run(sql`ALTER TABLE \`snapshots\` ADD \`unvalued_count\` numeric;`)
  await db.run(sql`ALTER TABLE \`fx_rates\` ADD \`observed_at\` text;`)
  await db.run(sql`CREATE INDEX \`fx_rates_observed_at_idx\` ON \`fx_rates\` (\`observed_at\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX \`fx_rates_observed_at_idx\`;`)
  await db.run(sql`ALTER TABLE \`fx_rates\` DROP COLUMN \`observed_at\`;`)
  await db.run(sql`ALTER TABLE \`snapshots\` DROP COLUMN \`valued_count\`;`)
  await db.run(sql`ALTER TABLE \`snapshots\` DROP COLUMN \`unvalued_count\`;`)
}
