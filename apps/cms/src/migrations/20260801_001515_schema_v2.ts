import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`snapshots\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`date\` text NOT NULL,
  	\`base_currency\` text NOT NULL,
  	\`total_value\` numeric NOT NULL,
  	\`breakdown\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS \`snapshots_date_idx\` ON \`snapshots\` (\`date\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`snapshots_updated_at_idx\` ON \`snapshots\` (\`updated_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`snapshots_created_at_idx\` ON \`snapshots\` (\`created_at\`);`,
  )
  await db.run(sql`ALTER TABLE \`accounts\` ADD \`archived\` integer DEFAULT false;`)
  await db.run(sql`CREATE INDEX \`accounts_archived_idx\` ON \`accounts\` (\`archived\`);`)
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`valuation\` text DEFAULT 'manual' NOT NULL;`)
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`unit_multiplier\` numeric DEFAULT 1;`)
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`cost_basis_as_of\` text;`)
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`closed_at\` text;`)
  await db.run(sql`CREATE INDEX \`holdings_closed_at_idx\` ON \`holdings\` (\`closed_at\`);`)
  await db.run(
    sql`ALTER TABLE \`_holdings_v\` ADD \`version_valuation\` text DEFAULT 'manual' NOT NULL;`,
  )
  await db.run(sql`ALTER TABLE \`_holdings_v\` ADD \`version_unit_multiplier\` numeric DEFAULT 1;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` ADD \`version_cost_basis_as_of\` text;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` ADD \`version_closed_at\` text;`)
  await db.run(
    sql`CREATE INDEX \`_holdings_v_version_version_closed_at_idx\` ON \`_holdings_v\` (\`version_closed_at\`);`,
  )
  await db.run(sql`ALTER TABLE \`fx_rates\` ADD \`title\` text;`)
  await db.run(
    sql`CREATE UNIQUE INDEX \`base_quote_fetchedAt_idx\` ON \`fx_rates\` (\`base\`,\`quote\`,\`fetched_at\`);`,
  )
  await db.run(sql`ALTER TABLE \`price_fetch_log\` ADD \`title\` text;`)
  await db.run(sql`CREATE INDEX \`symbol_at_idx\` ON \`price_fetch_log\` (\`symbol\`,\`at\`);`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`role\` text DEFAULT 'owner' NOT NULL;`)
  await db.run(sql`CREATE INDEX \`users_role_idx\` ON \`users\` (\`role\`);`)
  await db.run(
    sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`snapshots_id\` integer REFERENCES snapshots(id);`,
  )
  await db.run(
    sql`CREATE INDEX \`payload_locked_documents_rels_snapshots_id_idx\` ON \`payload_locked_documents_rels\` (\`snapshots_id\`);`,
  )
  await db.run(
    sql`ALTER TABLE \`settings\` ADD \`price_stale_after_minutes\` numeric DEFAULT 120 NOT NULL;`,
  )
  await db.run(sql`ALTER TABLE \`settings\` ADD \`fx_stale_after_hours\` numeric DEFAULT 36 NOT NULL;`)
  await db.run(
    sql`ALTER TABLE \`settings\` ADD \`manual_value_stale_after_days\` numeric DEFAULT 180 NOT NULL;`,
  )
  await db.run(sql`ALTER TABLE \`settings\` DROP COLUMN \`stale_after_minutes\`;`)
  await db.run(
    sql`CREATE UNIQUE INDEX \`symbol_fetchedAt_idx\` ON \`prices\` (\`symbol\`,\`fetched_at\`);`,
  )
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX \`symbol_fetchedAt_idx\`;`)
  await db.run(sql`ALTER TABLE \`settings\` ADD \`stale_after_minutes\` numeric DEFAULT 120;`)
  await db.run(sql`ALTER TABLE \`settings\` DROP COLUMN \`manual_value_stale_after_days\`;`)
  await db.run(sql`ALTER TABLE \`settings\` DROP COLUMN \`fx_stale_after_hours\`;`)
  await db.run(sql`ALTER TABLE \`settings\` DROP COLUMN \`price_stale_after_minutes\`;`)
  await db.run(sql`DROP INDEX \`payload_locked_documents_rels_snapshots_id_idx\`;`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` DROP COLUMN \`snapshots_id\`;`)
  await db.run(sql`DROP INDEX \`users_role_idx\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`role\`;`)
  await db.run(sql`DROP INDEX \`symbol_at_idx\`;`)
  await db.run(sql`ALTER TABLE \`price_fetch_log\` DROP COLUMN \`title\`;`)
  await db.run(sql`DROP INDEX \`base_quote_fetchedAt_idx\`;`)
  await db.run(sql`ALTER TABLE \`fx_rates\` DROP COLUMN \`title\`;`)
  await db.run(sql`DROP INDEX \`_holdings_v_version_version_closed_at_idx\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_closed_at\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_cost_basis_as_of\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_unit_multiplier\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_valuation\`;`)
  await db.run(sql`DROP INDEX \`holdings_closed_at_idx\`;`)
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`closed_at\`;`)
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`cost_basis_as_of\`;`)
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`unit_multiplier\`;`)
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`valuation\`;`)
  await db.run(sql`DROP INDEX \`accounts_archived_idx\`;`)
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`archived\`;`)
  await db.run(sql`DROP TABLE IF EXISTS \`snapshots\`;`)
}
