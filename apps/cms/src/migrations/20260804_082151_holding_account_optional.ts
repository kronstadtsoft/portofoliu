import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`__new_holdings\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text NOT NULL,
  	\`account_id\` integer,
  	\`kind\` text,
  	\`symbol\` text,
  	\`quantity\` numeric DEFAULT 1 NOT NULL,
  	\`cost_basis_amount\` numeric,
  	\`cost_basis_currency\` text,
  	\`manual_value_amount\` numeric,
  	\`manual_value_currency\` text,
  	\`manual_value_as_of\` text,
  	\`notes\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`valuation\` text DEFAULT 'manual' NOT NULL,
  	\`unit_multiplier\` numeric DEFAULT 1,
  	\`cost_basis_as_of\` text,
  	\`closed_at\` text,
  	\`owner_id\` integer REFERENCES users(id) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new_holdings\`("id", "name", "account_id", "kind", "symbol", "quantity", "cost_basis_amount", "cost_basis_currency", "manual_value_amount", "manual_value_currency", "manual_value_as_of", "notes", "updated_at", "created_at", "valuation", "unit_multiplier", "cost_basis_as_of", "closed_at", "owner_id") SELECT "id", "name", "account_id", "kind", "symbol", "quantity", "cost_basis_amount", "cost_basis_currency", "manual_value_amount", "manual_value_currency", "manual_value_as_of", "notes", "updated_at", "created_at", "valuation", "unit_multiplier", "cost_basis_as_of", "closed_at", "owner_id" FROM \`holdings\`;`)

  await db.run(sql`CREATE TABLE \`__new__holdings_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_name\` text NOT NULL,
  	\`version_account_id\` integer,
  	\`version_kind\` text,
  	\`version_symbol\` text,
  	\`version_quantity\` numeric DEFAULT 1 NOT NULL,
  	\`version_cost_basis_amount\` numeric,
  	\`version_cost_basis_currency\` text,
  	\`version_manual_value_amount\` numeric,
  	\`version_manual_value_currency\` text,
  	\`version_manual_value_as_of\` text,
  	\`version_notes\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`version_valuation\` text DEFAULT 'manual' NOT NULL,
  	\`version_unit_multiplier\` numeric DEFAULT 1,
  	\`version_cost_basis_as_of\` text,
  	\`version_closed_at\` text,
  	\`version_owner_id\` integer REFERENCES users(id) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`__new_holdings\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new__holdings_v\`("id", "parent_id", "version_name", "version_account_id", "version_kind", "version_symbol", "version_quantity", "version_cost_basis_amount", "version_cost_basis_currency", "version_manual_value_amount", "version_manual_value_currency", "version_manual_value_as_of", "version_notes", "version_updated_at", "version_created_at", "created_at", "updated_at", "version_valuation", "version_unit_multiplier", "version_cost_basis_as_of", "version_closed_at", "version_owner_id") SELECT "id", "parent_id", "version_name", "version_account_id", "version_kind", "version_symbol", "version_quantity", "version_cost_basis_amount", "version_cost_basis_currency", "version_manual_value_amount", "version_manual_value_currency", "version_manual_value_as_of", "version_notes", "version_updated_at", "version_created_at", "created_at", "updated_at", "version_valuation", "version_unit_multiplier", "version_cost_basis_as_of", "version_closed_at", "version_owner_id" FROM \`_holdings_v\`;`)

  await db.run(sql`CREATE TABLE \`__events_holding_backup\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`holding_id\` integer NOT NULL
  );
  `)
  await db.run(
    sql`INSERT INTO \`__events_holding_backup\` ("id", "holding_id") SELECT "id", "holding_id" FROM \`events\` WHERE "holding_id" IS NOT NULL;`,
  )

  await db.run(sql`DROP TABLE \`_holdings_v\`;`)
  await db.run(sql`DROP TABLE \`holdings\`;`)
  await db.run(sql`ALTER TABLE \`__new_holdings\` RENAME TO \`holdings\`;`)
  await db.run(sql`ALTER TABLE \`__new__holdings_v\` RENAME TO \`_holdings_v\`;`)

  await db.run(sql`CREATE INDEX \`holdings_account_idx\` ON \`holdings\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`holdings_symbol_idx\` ON \`holdings\` (\`symbol\`);`)
  await db.run(sql`CREATE INDEX \`holdings_updated_at_idx\` ON \`holdings\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`holdings_created_at_idx\` ON \`holdings\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`holdings_closed_at_idx\` ON \`holdings\` (\`closed_at\`);`)
  await db.run(sql`CREATE INDEX \`holdings_owner_idx\` ON \`holdings\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_parent_idx\` ON \`_holdings_v\` (\`parent_id\`);`)
  await db.run(
    sql`CREATE INDEX \`_holdings_v_version_version_account_idx\` ON \`_holdings_v\` (\`version_account_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX \`_holdings_v_version_version_symbol_idx\` ON \`_holdings_v\` (\`version_symbol\`);`,
  )
  await db.run(
    sql`CREATE INDEX \`_holdings_v_version_version_updated_at_idx\` ON \`_holdings_v\` (\`version_updated_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX \`_holdings_v_version_version_created_at_idx\` ON \`_holdings_v\` (\`version_created_at\`);`,
  )
  await db.run(sql`CREATE INDEX \`_holdings_v_created_at_idx\` ON \`_holdings_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_updated_at_idx\` ON \`_holdings_v\` (\`updated_at\`);`)
  await db.run(
    sql`CREATE INDEX \`_holdings_v_version_version_closed_at_idx\` ON \`_holdings_v\` (\`version_closed_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX \`_holdings_v_version_version_owner_idx\` ON \`_holdings_v\` (\`version_owner_id\`);`,
  )

  await db.run(
    sql`UPDATE \`events\` SET \`holding_id\` = (SELECT \`b\`.\`holding_id\` FROM \`__events_holding_backup\` \`b\` WHERE \`b\`.\`id\` = \`events\`.\`id\`) WHERE \`id\` IN (SELECT \`b\`.\`id\` FROM \`__events_holding_backup\` \`b\` WHERE EXISTS (SELECT 1 FROM \`holdings\` \`h\` WHERE \`h\`.\`id\` = \`b\`.\`holding_id\`));`,
  )
  await db.run(
    sql`DELETE FROM \`payload_locked_documents\` WHERE \`id\` NOT IN (SELECT \`parent_id\` FROM \`payload_locked_documents_rels\`);`,
  )
  await db.run(sql`DROP TABLE \`__events_holding_backup\`;`)
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('irreversible: restore from the pre-migration export instead')
}
