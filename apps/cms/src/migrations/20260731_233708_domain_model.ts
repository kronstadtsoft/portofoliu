import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`accounts\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text NOT NULL,
  	\`type\` text,
  	\`institution\` text,
  	\`currency\` text NOT NULL,
  	\`notes\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`accounts_updated_at_idx\` ON \`accounts\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`accounts_created_at_idx\` ON \`accounts\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`holdings\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text NOT NULL,
  	\`account_id\` integer NOT NULL,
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
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`holdings_account_idx\` ON \`holdings\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`holdings_symbol_idx\` ON \`holdings\` (\`symbol\`);`)
  await db.run(sql`CREATE INDEX \`holdings_updated_at_idx\` ON \`holdings\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`holdings_created_at_idx\` ON \`holdings\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`_holdings_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_name\` text NOT NULL,
  	\`version_account_id\` integer NOT NULL,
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
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_holdings_v_parent_idx\` ON \`_holdings_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_version_version_account_idx\` ON \`_holdings_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_version_version_symbol_idx\` ON \`_holdings_v\` (\`version_symbol\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_version_version_updated_at_idx\` ON \`_holdings_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_version_version_created_at_idx\` ON \`_holdings_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_created_at_idx\` ON \`_holdings_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_updated_at_idx\` ON \`_holdings_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`prices\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`symbol\` text NOT NULL,
  	\`price\` numeric NOT NULL,
  	\`currency\` text NOT NULL,
  	\`source\` text,
  	\`fetched_at\` text NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`prices_symbol_idx\` ON \`prices\` (\`symbol\`);`)
  await db.run(sql`CREATE INDEX \`prices_fetched_at_idx\` ON \`prices\` (\`fetched_at\`);`)
  await db.run(sql`CREATE INDEX \`prices_updated_at_idx\` ON \`prices\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`prices_created_at_idx\` ON \`prices\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`fx_rates\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`base\` text NOT NULL,
  	\`quote\` text NOT NULL,
  	\`rate\` numeric NOT NULL,
  	\`source\` text,
  	\`fetched_at\` text NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`fx_rates_base_idx\` ON \`fx_rates\` (\`base\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_quote_idx\` ON \`fx_rates\` (\`quote\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_fetched_at_idx\` ON \`fx_rates\` (\`fetched_at\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_updated_at_idx\` ON \`fx_rates\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_created_at_idx\` ON \`fx_rates\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`price_fetch_log\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`symbol\` text,
  	\`source\` text,
  	\`ok\` integer,
  	\`message\` text,
  	\`at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`price_fetch_log_symbol_idx\` ON \`price_fetch_log\` (\`symbol\`);`)
  await db.run(sql`CREATE INDEX \`price_fetch_log_at_idx\` ON \`price_fetch_log\` (\`at\`);`)
  await db.run(sql`CREATE INDEX \`price_fetch_log_updated_at_idx\` ON \`price_fetch_log\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`price_fetch_log_created_at_idx\` ON \`price_fetch_log\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`tags\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text NOT NULL,
  	\`kind\` text DEFAULT 'idea-source',
  	\`color\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`tags_name_idx\` ON \`tags\` (\`name\`);`)
  await db.run(sql`CREATE INDEX \`tags_updated_at_idx\` ON \`tags\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`tags_created_at_idx\` ON \`tags\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`research_updates\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`date\` text NOT NULL,
  	\`note\` text NOT NULL,
  	\`price_at_update\` numeric,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`research\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`research_updates_order_idx\` ON \`research_updates\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`research_updates_parent_id_idx\` ON \`research_updates\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`research\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`company\` text NOT NULL,
  	\`ticker\` text,
  	\`status\` text DEFAULT 'watchlist' NOT NULL,
  	\`description\` text,
  	\`thesis\` text,
  	\`bull_case\` text,
  	\`bear_case\` text,
  	\`intrinsic_value_value_per_share\` numeric,
  	\`intrinsic_value_currency\` text,
  	\`intrinsic_value_method\` text,
  	\`intrinsic_value_notes\` text,
  	\`intrinsic_value_as_of\` text,
  	\`expected_return_annualized_pct\` numeric,
  	\`expected_return_horizon_years\` numeric,
  	\`expected_return_notes\` text,
  	\`checklist_durable_moat\` integer,
  	\`checklist_durable_moat_note\` text,
  	\`checklist_high_roic\` integer,
  	\`checklist_high_roic_note\` text,
  	\`checklist_balance_sheet_strength\` integer,
  	\`checklist_balance_sheet_strength_note\` text,
  	\`checklist_honest_able_management\` integer,
  	\`checklist_honest_able_management_note\` text,
  	\`checklist_predictable_earnings\` integer,
  	\`checklist_predictable_earnings_note\` text,
  	\`checklist_pricing_power\` integer,
  	\`checklist_pricing_power_note\` text,
  	\`checklist_reinvestment_runway\` integer,
  	\`checklist_reinvestment_runway_note\` text,
  	\`checklist_insider_alignment\` integer,
  	\`checklist_insider_alignment_note\` text,
  	\`indicators_pe\` numeric,
  	\`indicators_fcf_yield\` numeric,
  	\`indicators_roic\` numeric,
  	\`indicators_debt_to_ebitda\` numeric,
  	\`indicators_revenue_cagr5y\` numeric,
  	\`indicators_owner_earnings_yield\` numeric,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`research_ticker_idx\` ON \`research\` (\`ticker\`);`)
  await db.run(sql`CREATE INDEX \`research_updated_at_idx\` ON \`research\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`research_created_at_idx\` ON \`research\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`research_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`tags_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`research\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`tags_id\`) REFERENCES \`tags\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`research_rels_order_idx\` ON \`research_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`research_rels_parent_idx\` ON \`research_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`research_rels_path_idx\` ON \`research_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`research_rels_tags_id_idx\` ON \`research_rels\` (\`tags_id\`);`)
  await db.run(sql`CREATE TABLE \`_research_v_version_updates\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`date\` text NOT NULL,
  	\`note\` text NOT NULL,
  	\`price_at_update\` numeric,
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_research_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_research_v_version_updates_order_idx\` ON \`_research_v_version_updates\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_research_v_version_updates_parent_id_idx\` ON \`_research_v_version_updates\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_research_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_company\` text NOT NULL,
  	\`version_ticker\` text,
  	\`version_status\` text DEFAULT 'watchlist' NOT NULL,
  	\`version_description\` text,
  	\`version_thesis\` text,
  	\`version_bull_case\` text,
  	\`version_bear_case\` text,
  	\`version_intrinsic_value_value_per_share\` numeric,
  	\`version_intrinsic_value_currency\` text,
  	\`version_intrinsic_value_method\` text,
  	\`version_intrinsic_value_notes\` text,
  	\`version_intrinsic_value_as_of\` text,
  	\`version_expected_return_annualized_pct\` numeric,
  	\`version_expected_return_horizon_years\` numeric,
  	\`version_expected_return_notes\` text,
  	\`version_checklist_durable_moat\` integer,
  	\`version_checklist_durable_moat_note\` text,
  	\`version_checklist_high_roic\` integer,
  	\`version_checklist_high_roic_note\` text,
  	\`version_checklist_balance_sheet_strength\` integer,
  	\`version_checklist_balance_sheet_strength_note\` text,
  	\`version_checklist_honest_able_management\` integer,
  	\`version_checklist_honest_able_management_note\` text,
  	\`version_checklist_predictable_earnings\` integer,
  	\`version_checklist_predictable_earnings_note\` text,
  	\`version_checklist_pricing_power\` integer,
  	\`version_checklist_pricing_power_note\` text,
  	\`version_checklist_reinvestment_runway\` integer,
  	\`version_checklist_reinvestment_runway_note\` text,
  	\`version_checklist_insider_alignment\` integer,
  	\`version_checklist_insider_alignment_note\` text,
  	\`version_indicators_pe\` numeric,
  	\`version_indicators_fcf_yield\` numeric,
  	\`version_indicators_roic\` numeric,
  	\`version_indicators_debt_to_ebitda\` numeric,
  	\`version_indicators_revenue_cagr5y\` numeric,
  	\`version_indicators_owner_earnings_yield\` numeric,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`research\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_research_v_parent_idx\` ON \`_research_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_research_v_version_version_ticker_idx\` ON \`_research_v\` (\`version_ticker\`);`)
  await db.run(sql`CREATE INDEX \`_research_v_version_version_updated_at_idx\` ON \`_research_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_research_v_version_version_created_at_idx\` ON \`_research_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_research_v_created_at_idx\` ON \`_research_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_research_v_updated_at_idx\` ON \`_research_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_research_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`tags_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_research_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`tags_id\`) REFERENCES \`tags\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_research_v_rels_order_idx\` ON \`_research_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_research_v_rels_parent_idx\` ON \`_research_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_research_v_rels_path_idx\` ON \`_research_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_research_v_rels_tags_id_idx\` ON \`_research_v_rels\` (\`tags_id\`);`)
  await db.run(sql`CREATE TABLE \`artifacts\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`type\` text NOT NULL,
  	\`research_id\` integer,
  	\`year\` numeric,
  	\`notes\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`url\` text,
  	\`thumbnail_u_r_l\` text,
  	\`filename\` text,
  	\`mime_type\` text,
  	\`filesize\` numeric,
  	\`width\` numeric,
  	\`height\` numeric,
  	FOREIGN KEY (\`research_id\`) REFERENCES \`research\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`artifacts_research_idx\` ON \`artifacts\` (\`research_id\`);`)
  await db.run(sql`CREATE INDEX \`artifacts_updated_at_idx\` ON \`artifacts\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`artifacts_created_at_idx\` ON \`artifacts\` (\`created_at\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`artifacts_filename_idx\` ON \`artifacts\` (\`filename\`);`)
  await db.run(sql`CREATE TABLE \`events\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`title\` text NOT NULL,
  	\`date\` text NOT NULL,
  	\`type\` text NOT NULL,
  	\`holding_id\` integer,
  	\`research_id\` integer,
  	\`notes\` text,
  	\`done\` integer DEFAULT false,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`holding_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`research_id\`) REFERENCES \`research\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`events_date_idx\` ON \`events\` (\`date\`);`)
  await db.run(sql`CREATE INDEX \`events_holding_idx\` ON \`events\` (\`holding_id\`);`)
  await db.run(sql`CREATE INDEX \`events_research_idx\` ON \`events\` (\`research_id\`);`)
  await db.run(sql`CREATE INDEX \`events_updated_at_idx\` ON \`events\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`events_created_at_idx\` ON \`events\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`payload_kv\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`key\` text NOT NULL,
  	\`data\` text NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`payload_kv_key_idx\` ON \`payload_kv\` (\`key\`);`)
  await db.run(sql`CREATE TABLE \`settings\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`base_currency\` text DEFAULT 'EUR' NOT NULL,
  	\`stale_after_minutes\` numeric DEFAULT 120,
  	\`notes\` text,
  	\`updated_at\` text,
  	\`created_at\` text
  );
  `)
  await db.run(sql`DROP TABLE \`media\`;`)
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_payload_locked_documents_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`accounts_id\` integer,
  	\`holdings_id\` integer,
  	\`prices_id\` integer,
  	\`fx_rates_id\` integer,
  	\`price_fetch_log_id\` integer,
  	\`tags_id\` integer,
  	\`research_id\` integer,
  	\`artifacts_id\` integer,
  	\`events_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_locked_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`accounts_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`holdings_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`prices_id\`) REFERENCES \`prices\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`fx_rates_id\`) REFERENCES \`fx_rates\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`price_fetch_log_id\`) REFERENCES \`price_fetch_log\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`tags_id\`) REFERENCES \`tags\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`research_id\`) REFERENCES \`research\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`artifacts_id\`) REFERENCES \`artifacts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`events_id\`) REFERENCES \`events\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "accounts_id", "holdings_id", "prices_id", "fx_rates_id", "price_fetch_log_id", "tags_id", "research_id", "artifacts_id", "events_id", "users_id") SELECT "id", "order", "parent_id", "path", "accounts_id", "holdings_id", "prices_id", "fx_rates_id", "price_fetch_log_id", "tags_id", "research_id", "artifacts_id", "events_id", "users_id" FROM \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`ALTER TABLE \`__new_payload_locked_documents_rels\` RENAME TO \`payload_locked_documents_rels\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_order_idx\` ON \`payload_locked_documents_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_parent_idx\` ON \`payload_locked_documents_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_path_idx\` ON \`payload_locked_documents_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_holdings_id_idx\` ON \`payload_locked_documents_rels\` (\`holdings_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_prices_id_idx\` ON \`payload_locked_documents_rels\` (\`prices_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_fx_rates_id_idx\` ON \`payload_locked_documents_rels\` (\`fx_rates_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_price_fetch_log_id_idx\` ON \`payload_locked_documents_rels\` (\`price_fetch_log_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_tags_id_idx\` ON \`payload_locked_documents_rels\` (\`tags_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_research_id_idx\` ON \`payload_locked_documents_rels\` (\`research_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_artifacts_id_idx\` ON \`payload_locked_documents_rels\` (\`artifacts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_events_id_idx\` ON \`payload_locked_documents_rels\` (\`events_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_users_id_idx\` ON \`payload_locked_documents_rels\` (\`users_id\`);`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`name\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`enable_a_p_i_key\` integer;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`api_key\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`api_key_index\` text;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`media\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`alt\` text NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`url\` text,
  	\`thumbnail_u_r_l\` text,
  	\`filename\` text,
  	\`mime_type\` text,
  	\`filesize\` numeric,
  	\`width\` numeric,
  	\`height\` numeric
  );
  `)
  await db.run(sql`CREATE INDEX \`media_updated_at_idx\` ON \`media\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`media_created_at_idx\` ON \`media\` (\`created_at\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`media_filename_idx\` ON \`media\` (\`filename\`);`)
  await db.run(sql`DROP TABLE \`accounts\`;`)
  await db.run(sql`DROP TABLE \`holdings\`;`)
  await db.run(sql`DROP TABLE \`_holdings_v\`;`)
  await db.run(sql`DROP TABLE \`prices\`;`)
  await db.run(sql`DROP TABLE \`fx_rates\`;`)
  await db.run(sql`DROP TABLE \`price_fetch_log\`;`)
  await db.run(sql`DROP TABLE \`tags\`;`)
  await db.run(sql`DROP TABLE \`research_updates\`;`)
  await db.run(sql`DROP TABLE \`research\`;`)
  await db.run(sql`DROP TABLE \`research_rels\`;`)
  await db.run(sql`DROP TABLE \`_research_v_version_updates\`;`)
  await db.run(sql`DROP TABLE \`_research_v\`;`)
  await db.run(sql`DROP TABLE \`_research_v_rels\`;`)
  await db.run(sql`DROP TABLE \`artifacts\`;`)
  await db.run(sql`DROP TABLE \`events\`;`)
  await db.run(sql`DROP TABLE \`payload_kv\`;`)
  await db.run(sql`DROP TABLE \`settings\`;`)
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_payload_locked_documents_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`media_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_locked_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`media_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "users_id", "media_id") SELECT "id", "order", "parent_id", "path", "users_id", "media_id" FROM \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`ALTER TABLE \`__new_payload_locked_documents_rels\` RENAME TO \`payload_locked_documents_rels\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_order_idx\` ON \`payload_locked_documents_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_parent_idx\` ON \`payload_locked_documents_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_path_idx\` ON \`payload_locked_documents_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_users_id_idx\` ON \`payload_locked_documents_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_media_id_idx\` ON \`payload_locked_documents_rels\` (\`media_id\`);`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`name\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`enable_a_p_i_key\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`api_key\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`api_key_index\`;`)
}
