import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'


export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`user_settings\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer,
  	\`base_currency\` text DEFAULT 'EUR' NOT NULL,
  	\`price_stale_after_minutes\` numeric DEFAULT 120 NOT NULL,
  	\`fx_stale_after_hours\` numeric DEFAULT 36 NOT NULL,
  	\`manual_value_stale_after_days\` numeric DEFAULT 180 NOT NULL,
  	\`notes\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(
    sql`CREATE UNIQUE INDEX \`user_settings_owner_idx\` ON \`user_settings\` (\`owner_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX \`user_settings_updated_at_idx\` ON \`user_settings\` (\`updated_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX \`user_settings_created_at_idx\` ON \`user_settings\` (\`created_at\`);`,
  )

  await db.run(sql`INSERT INTO \`user_settings\` (\`owner_id\`, \`base_currency\`, \`price_stale_after_minutes\`, \`fx_stale_after_hours\`, \`manual_value_stale_after_days\`, \`notes\`) SELECT \`u\`.\`id\`, \`s\`.\`base_currency\`, \`s\`.\`price_stale_after_minutes\`, \`s\`.\`fx_stale_after_hours\`, \`s\`.\`manual_value_stale_after_days\`, \`s\`.\`notes\` FROM \`users\` \`u\` CROSS JOIN (SELECT \`base_currency\`, \`price_stale_after_minutes\`, \`fx_stale_after_hours\`, \`manual_value_stale_after_days\`, \`notes\` FROM \`settings\` ORDER BY \`id\` LIMIT 1) \`s\` WHERE \`u\`.\`role\` <> 'agent';`)
  await db.run(sql`INSERT INTO \`user_settings\` (\`owner_id\`) SELECT \`u\`.\`id\` FROM \`users\` \`u\` WHERE \`u\`.\`role\` <> 'agent' AND NOT EXISTS (SELECT 1 FROM \`user_settings\` \`x\` WHERE \`x\`.\`owner_id\` = \`u\`.\`id\`);`)
  await db.run(sql`DROP TABLE \`settings\`;`)

  await db.run(sql`ALTER TABLE \`accounts\` ADD \`owner_id\` integer REFERENCES users(id) ON UPDATE no action ON DELETE set null;`)
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`owner_id\` integer REFERENCES users(id) ON UPDATE no action ON DELETE set null;`)
  await db.run(sql`ALTER TABLE \`snapshots\` ADD \`owner_id\` integer REFERENCES users(id) ON UPDATE no action ON DELETE set null;`)
  await db.run(sql`ALTER TABLE \`tags\` ADD \`owner_id\` integer REFERENCES users(id) ON UPDATE no action ON DELETE set null;`)
  await db.run(sql`ALTER TABLE \`research\` ADD \`owner_id\` integer REFERENCES users(id) ON UPDATE no action ON DELETE set null;`)
  await db.run(sql`ALTER TABLE \`artifacts\` ADD \`owner_id\` integer REFERENCES users(id) ON UPDATE no action ON DELETE set null;`)
  await db.run(sql`ALTER TABLE \`events\` ADD \`owner_id\` integer REFERENCES users(id) ON UPDATE no action ON DELETE set null;`)
  await db.run(
    sql`ALTER TABLE \`_holdings_v\` ADD \`version_owner_id\` integer REFERENCES users(id) ON UPDATE no action ON DELETE set null;`,
  )
  await db.run(
    sql`ALTER TABLE \`_research_v\` ADD \`version_owner_id\` integer REFERENCES users(id) ON UPDATE no action ON DELETE set null;`,
  )

  await db.run(
    sql`UPDATE \`accounts\` SET \`owner_id\` = (SELECT \`id\` FROM \`users\` WHERE \`role\` = 'owner' ORDER BY \`id\` LIMIT 1);`,
  )
  await db.run(
    sql`UPDATE \`holdings\` SET \`owner_id\` = (SELECT \`id\` FROM \`users\` WHERE \`role\` = 'owner' ORDER BY \`id\` LIMIT 1);`,
  )
  await db.run(
    sql`UPDATE \`snapshots\` SET \`owner_id\` = (SELECT \`id\` FROM \`users\` WHERE \`role\` = 'owner' ORDER BY \`id\` LIMIT 1);`,
  )
  await db.run(
    sql`UPDATE \`tags\` SET \`owner_id\` = (SELECT \`id\` FROM \`users\` WHERE \`role\` = 'owner' ORDER BY \`id\` LIMIT 1);`,
  )
  await db.run(
    sql`UPDATE \`research\` SET \`owner_id\` = (SELECT \`id\` FROM \`users\` WHERE \`role\` = 'owner' ORDER BY \`id\` LIMIT 1);`,
  )
  await db.run(
    sql`UPDATE \`artifacts\` SET \`owner_id\` = (SELECT \`id\` FROM \`users\` WHERE \`role\` = 'owner' ORDER BY \`id\` LIMIT 1);`,
  )
  await db.run(
    sql`UPDATE \`events\` SET \`owner_id\` = (SELECT \`id\` FROM \`users\` WHERE \`role\` = 'owner' ORDER BY \`id\` LIMIT 1);`,
  )
  await db.run(
    sql`UPDATE \`_holdings_v\` SET \`version_owner_id\` = COALESCE((SELECT \`h\`.\`owner_id\` FROM \`holdings\` \`h\` WHERE \`h\`.\`id\` = \`_holdings_v\`.\`parent_id\`), (SELECT \`id\` FROM \`users\` WHERE \`role\` = 'owner' ORDER BY \`id\` LIMIT 1));`,
  )
  await db.run(
    sql`UPDATE \`_research_v\` SET \`version_owner_id\` = COALESCE((SELECT \`r\`.\`owner_id\` FROM \`research\` \`r\` WHERE \`r\`.\`id\` = \`_research_v\`.\`parent_id\`), (SELECT \`id\` FROM \`users\` WHERE \`role\` = 'owner' ORDER BY \`id\` LIMIT 1));`,
  )

  await db.run(sql`CREATE INDEX \`accounts_owner_idx\` ON \`accounts\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`holdings_owner_idx\` ON \`holdings\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`snapshots_owner_idx\` ON \`snapshots\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`tags_owner_idx\` ON \`tags\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`research_owner_idx\` ON \`research\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`artifacts_owner_idx\` ON \`artifacts\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`events_owner_idx\` ON \`events\` (\`owner_id\`);`)
  await db.run(
    sql`CREATE INDEX \`_holdings_v_version_version_owner_idx\` ON \`_holdings_v\` (\`version_owner_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX \`_research_v_version_version_owner_idx\` ON \`_research_v\` (\`version_owner_id\`);`,
  )

  await db.run(sql`DROP INDEX \`snapshots_date_idx\`;`)
  await db.run(sql`CREATE INDEX \`snapshots_date_idx\` ON \`snapshots\` (\`date\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`owner_date_idx\` ON \`snapshots\` (\`owner_id\`,\`date\`);`)
  await db.run(sql`DROP INDEX \`tags_name_idx\`;`)
  await db.run(sql`CREATE INDEX \`tags_name_idx\` ON \`tags\` (\`name\`);`)

  await db.run(
    sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`user_settings_id\` integer REFERENCES user_settings(id);`,
  )
  await db.run(
    sql`CREATE INDEX \`payload_locked_documents_rels_user_settings_id_idx\` ON \`payload_locked_documents_rels\` (\`user_settings_id\`);`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX \`payload_locked_documents_rels_user_settings_id_idx\`;`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` DROP COLUMN \`user_settings_id\`;`)

  await db.run(sql`DROP INDEX \`tags_name_idx\`;`)
  await db.run(sql`CREATE UNIQUE INDEX \`tags_name_idx\` ON \`tags\` (\`name\`);`)
  await db.run(sql`DROP INDEX \`owner_date_idx\`;`)
  await db.run(sql`DROP INDEX \`snapshots_date_idx\`;`)
  await db.run(sql`CREATE UNIQUE INDEX \`snapshots_date_idx\` ON \`snapshots\` (\`date\`);`)

  await db.run(sql`DROP INDEX \`_research_v_version_version_owner_idx\`;`)
  await db.run(sql`DROP INDEX \`_holdings_v_version_version_owner_idx\`;`)
  await db.run(sql`DROP INDEX \`events_owner_idx\`;`)
  await db.run(sql`DROP INDEX \`artifacts_owner_idx\`;`)
  await db.run(sql`DROP INDEX \`research_owner_idx\`;`)
  await db.run(sql`DROP INDEX \`tags_owner_idx\`;`)
  await db.run(sql`DROP INDEX \`snapshots_owner_idx\`;`)
  await db.run(sql`DROP INDEX \`holdings_owner_idx\`;`)
  await db.run(sql`DROP INDEX \`accounts_owner_idx\`;`)

  await db.run(sql`ALTER TABLE \`_research_v\` DROP COLUMN \`version_owner_id\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_owner_id\`;`)
  await db.run(sql`ALTER TABLE \`events\` DROP COLUMN \`owner_id\`;`)
  await db.run(sql`ALTER TABLE \`artifacts\` DROP COLUMN \`owner_id\`;`)
  await db.run(sql`ALTER TABLE \`research\` DROP COLUMN \`owner_id\`;`)
  await db.run(sql`ALTER TABLE \`tags\` DROP COLUMN \`owner_id\`;`)
  await db.run(sql`ALTER TABLE \`snapshots\` DROP COLUMN \`owner_id\`;`)
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`owner_id\`;`)
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`owner_id\`;`)

  await db.run(sql`CREATE TABLE \`settings\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`base_currency\` text DEFAULT 'EUR' NOT NULL,
  	\`notes\` text,
  	\`updated_at\` text,
  	\`created_at\` text,
  	\`price_stale_after_minutes\` numeric DEFAULT 120 NOT NULL,
  	\`fx_stale_after_hours\` numeric DEFAULT 36 NOT NULL,
  	\`manual_value_stale_after_days\` numeric DEFAULT 180 NOT NULL
  );
  `)
  await db.run(sql`INSERT INTO \`settings\` (\`id\`, \`base_currency\`, \`notes\`, \`updated_at\`, \`created_at\`, \`price_stale_after_minutes\`, \`fx_stale_after_hours\`, \`manual_value_stale_after_days\`) SELECT 1, \`base_currency\`, \`notes\`, \`updated_at\`, \`created_at\`, \`price_stale_after_minutes\`, \`fx_stale_after_hours\`, \`manual_value_stale_after_days\` FROM \`user_settings\` WHERE \`owner_id\` = (SELECT \`id\` FROM \`users\` WHERE \`role\` = 'owner' ORDER BY \`id\` LIMIT 1);`)
  await db.run(sql`DROP TABLE \`user_settings\`;`)
}
