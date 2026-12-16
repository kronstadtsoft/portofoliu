import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

type Db = MigrateUpArgs['db']

type Statement = Parameters<Db['run']>[0]

const DUPLICATE_COLUMN = 'duplicate column name'

const MISSING_COLUMN = 'no such column'

const LEGACY_ITEMS = [
  { column: 'checklist_durable_moat', key: 'durableMoat', label: 'Durable moat' },
  { column: 'checklist_high_roic', key: 'highRoic', label: 'High ROIC' },
  {
    column: 'checklist_balance_sheet_strength',
    key: 'balanceSheetStrength',
    label: 'Balance sheet strength',
  },
  {
    column: 'checklist_honest_able_management',
    key: 'honestAbleManagement',
    label: 'Honest, able management',
  },
  {
    column: 'checklist_predictable_earnings',
    key: 'predictableEarnings',
    label: 'Predictable earnings',
  },
  { column: 'checklist_pricing_power', key: 'pricingPower', label: 'Pricing power' },
  {
    column: 'checklist_reinvestment_runway',
    key: 'reinvestmentRunway',
    label: 'Reinvestment runway',
  },
  { column: 'checklist_insider_alignment', key: 'insiderAlignment', label: 'Insider alignment' },
] as const

const CAUSE_DEPTH = 6

const causeChain = (error: unknown): string => {
  const parts: string[] = []
  let current: unknown = error
  while (current !== null && current !== undefined && parts.length < CAUSE_DEPTH) {
    parts.push(String(current))
    current = (current as { cause?: unknown }).cause
  }
  return parts.join(' | ')
}

const tolerating = async (db: Db, needle: string, statement: Statement): Promise<void> => {
  try {
    await db.run(statement)
  } catch (error) {
    if (!causeChain(error).includes(needle)) {
      throw error
    }
  }
}

const addColumn = (db: Db, statement: Statement): Promise<void> =>
  tolerating(db, DUPLICATE_COLUMN, statement)

const dropColumn = (db: Db, statement: Statement): Promise<void> =>
  tolerating(db, MISSING_COLUMN, statement)

const quoted = (value: string): string => `'${value.replace(/'/g, "''")}'`

const backfill = ({ column, key, label }: (typeof LEGACY_ITEMS)[number]): string =>
  'INSERT OR IGNORE INTO `research_checklist_items` ' +
  '(`_order`, `_parent_id`, `id`, `key`, `label`, `checked`, `note`) SELECT ' +
  '(SELECT count(*) FROM `research_checklist_items` `held` ' +
  'WHERE `held`.`_parent_id` = `r`.`id`) + 1, `r`.`id`, ' +
  `\`r\`.\`id\` || '-${key}', '${key}', ${quoted(label)}, ` +
  `CASE WHEN \`r\`.\`${column}\` = 1 THEN 1 ELSE 0 END, \`r\`.\`${column}_note\` ` +
  'FROM `research` `r`;'

const backfillVersions = ({ column, key, label }: (typeof LEGACY_ITEMS)[number]): string =>
  'INSERT INTO `_research_v_version_checklist_items` ' +
  '(`_order`, `_parent_id`, `key`, `label`, `checked`, `note`, `_uuid`) SELECT ' +
  '(SELECT count(*) FROM `_research_v_version_checklist_items` `held` ' +
  'WHERE `held`.`_parent_id` = `v`.`id`) + 1, `v`.`id`, ' +
  `'${key}', ${quoted(label)}, ` +
  `CASE WHEN \`v\`.\`version_${column}\` = 1 THEN 1 ELSE 0 END, ` +
  `\`v\`.\`version_${column}_note\`, \`v\`.\`parent_id\` || '-${key}' ` +
  'FROM `_research_v` `v` WHERE NOT EXISTS (SELECT 1 FROM ' +
  '`_research_v_version_checklist_items` `x` ' +
  `WHERE \`x\`.\`_parent_id\` = \`v\`.\`id\` AND \`x\`.\`key\` = '${key}');`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`checklist_templates\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer,
  	\`name\` text NOT NULL,
  	\`description\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`checklist_templates_owner_idx\` ON \`checklist_templates\` (\`owner_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`checklist_templates_updated_at_idx\` ON \`checklist_templates\` (\`updated_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`checklist_templates_created_at_idx\` ON \`checklist_templates\` (\`created_at\`);`,
  )
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`checklist_templates_items\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`key\` text NOT NULL,
  	\`label\` text NOT NULL,
  	\`hint\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`checklist_templates\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`checklist_templates_items_order_idx\` ON \`checklist_templates_items\` (\`_order\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`checklist_templates_items_parent_id_idx\` ON \`checklist_templates_items\` (\`_parent_id\`);`,
  )
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`research_checklist_items\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`key\` text NOT NULL,
  	\`label\` text NOT NULL,
  	\`checked\` integer DEFAULT false,
  	\`note\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`research\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`research_checklist_items_order_idx\` ON \`research_checklist_items\` (\`_order\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`research_checklist_items_parent_id_idx\` ON \`research_checklist_items\` (\`_parent_id\`);`,
  )
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`_research_v_version_checklist_items\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`key\` text NOT NULL,
  	\`label\` text NOT NULL,
  	\`checked\` integer DEFAULT false,
  	\`note\` text,
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_research_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_research_v_version_checklist_items_order_idx\` ON \`_research_v_version_checklist_items\` (\`_order\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_research_v_version_checklist_items_parent_id_idx\` ON \`_research_v_version_checklist_items\` (\`_parent_id\`);`,
  )
  await addColumn(
    db,
    sql`ALTER TABLE \`research\` ADD \`checklist_template_id\` integer REFERENCES checklist_templates(id) ON UPDATE no action ON DELETE set null;`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`research_checklist_template_idx\` ON \`research\` (\`checklist_template_id\`);`,
  )
  await addColumn(
    db,
    sql`ALTER TABLE \`_research_v\` ADD \`version_checklist_template_id\` integer REFERENCES checklist_templates(id) ON UPDATE no action ON DELETE set null;`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_research_v_version_version_checklist_template_idx\` ON \`_research_v\` (\`version_checklist_template_id\`);`,
  )
  await addColumn(
    db,
    sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`checklist_templates_id\` integer REFERENCES checklist_templates(id);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_checklist_templates_id_idx\` ON \`payload_locked_documents_rels\` (\`checklist_templates_id\`);`,
  )
  for (const item of LEGACY_ITEMS) {
    await tolerating(db, MISSING_COLUMN, sql.raw(backfill(item)))
    await tolerating(db, MISSING_COLUMN, sql.raw(backfillVersions(item)))
  }
  for (const { column } of LEGACY_ITEMS) {
    await dropColumn(db, sql.raw(`ALTER TABLE \`research\` DROP COLUMN \`${column}\`;`))
    await dropColumn(db, sql.raw(`ALTER TABLE \`research\` DROP COLUMN \`${column}_note\`;`))
    await dropColumn(
      db,
      sql.raw(`ALTER TABLE \`_research_v\` DROP COLUMN \`version_${column}\`;`),
    )
    await dropColumn(
      db,
      sql.raw(`ALTER TABLE \`_research_v\` DROP COLUMN \`version_${column}_note\`;`),
    )
  }
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('irreversible: restore from the pre-migration export instead')
}
