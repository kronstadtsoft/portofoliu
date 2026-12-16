import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`lifecycle\` text DEFAULT 'active' NOT NULL;`)
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`lifecycle_changed_at\` text;`)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`holdings_lifecycle_idx\` ON \`holdings\` (\`lifecycle\`);`,
  )
  await db.run(
    sql`ALTER TABLE \`_holdings_v\` ADD \`version_lifecycle\` text DEFAULT 'active' NOT NULL;`,
  )
  await db.run(sql`ALTER TABLE \`_holdings_v\` ADD \`version_lifecycle_changed_at\` text;`)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_holdings_v_version_version_lifecycle_idx\` ON \`_holdings_v\` (\`version_lifecycle\`);`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX IF EXISTS \`holdings_lifecycle_idx\`;`)
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`lifecycle\`;`)
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`lifecycle_changed_at\`;`)
  await db.run(sql`DROP INDEX IF EXISTS \`_holdings_v_version_version_lifecycle_idx\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_lifecycle\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_lifecycle_changed_at\`;`)
}
