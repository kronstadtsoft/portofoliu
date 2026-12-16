import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

type Db = MigrateUpArgs['db']

type Statement = Parameters<Db['run']>[0]

const DUPLICATE_COLUMN = 'duplicate column name'

const CAUSE_DEPTH = 6

const BUY_ZONE_COLUMNS = [
  { name: 'low', type: 'numeric' },
  { name: 'high', type: 'numeric' },
  { name: 'currency', type: 'text' },
  { name: 'rationale_note', type: 'text' },
  { name: 'derived_from_value_value', type: 'numeric' },
  { name: 'derived_from_value_basis', type: 'text' },
  { name: 'stale', type: 'integer' },
] as const

const causeChain = (error: unknown): string => {
  const parts: string[] = []
  let current: unknown = error
  while (current !== null && current !== undefined && parts.length < CAUSE_DEPTH) {
    parts.push(String(current))
    current = (current as { cause?: unknown }).cause
  }
  return parts.join(' | ')
}

const addColumn = async (db: Db, statement: Statement): Promise<void> => {
  try {
    await db.run(statement)
  } catch (error) {
    if (!causeChain(error).includes(DUPLICATE_COLUMN)) {
      throw error
    }
  }
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`alerts\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer,
  	\`research_id\` integer,
  	\`holding_id\` integer,
  	\`rule\` text DEFAULT 'enters-buy-zone' NOT NULL,
  	\`threshold\` numeric,
  	\`currency\` text,
  	\`active\` integer DEFAULT true,
  	\`last_fired_at\` text,
  	\`cooldown_hours\` numeric DEFAULT 168 NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`research_id\`) REFERENCES \`research\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`holding_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`alerts_owner_idx\` ON \`alerts\` (\`owner_id\`);`)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`alerts_research_idx\` ON \`alerts\` (\`research_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`alerts_holding_idx\` ON \`alerts\` (\`holding_id\`);`,
  )
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`alerts_active_idx\` ON \`alerts\` (\`active\`);`)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`alerts_updated_at_idx\` ON \`alerts\` (\`updated_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`alerts_created_at_idx\` ON \`alerts\` (\`created_at\`);`,
  )
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`alert_events\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer,
  	\`alert_id\` integer,
  	\`fired_at\` text NOT NULL,
  	\`message\` text NOT NULL,
  	\`price\` numeric,
  	\`currency\` text,
  	\`acknowledged_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`alert_id\`) REFERENCES \`alerts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`alert_events_owner_idx\` ON \`alert_events\` (\`owner_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`alert_events_alert_idx\` ON \`alert_events\` (\`alert_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`alert_events_fired_at_idx\` ON \`alert_events\` (\`fired_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`alert_events_acknowledged_at_idx\` ON \`alert_events\` (\`acknowledged_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`alert_events_updated_at_idx\` ON \`alert_events\` (\`updated_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`alert_events_created_at_idx\` ON \`alert_events\` (\`created_at\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`owner_firedAt_idx\` ON \`alert_events\` (\`owner_id\`,\`fired_at\`);`,
  )
  for (const column of BUY_ZONE_COLUMNS) {
    await addColumn(
      db,
      sql.raw(`ALTER TABLE \`research\` ADD \`buy_zone_${column.name}\` ${column.type};`),
    )
    await addColumn(
      db,
      sql.raw(`ALTER TABLE \`_research_v\` ADD \`version_buy_zone_${column.name}\` ${column.type};`),
    )
  }
  await addColumn(
    db,
    sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`alerts_id\` integer REFERENCES alerts(id);`,
  )
  await addColumn(
    db,
    sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`alert_events_id\` integer REFERENCES alert_events(id);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_alerts_id_idx\` ON \`payload_locked_documents_rels\` (\`alerts_id\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_alert_events_id_idx\` ON \`payload_locked_documents_rels\` (\`alert_events_id\`);`,
  )
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('irreversible: restore from the pre-migration export instead')
}
