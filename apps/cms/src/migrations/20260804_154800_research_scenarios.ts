import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

type Db = MigrateUpArgs['db']

type Statement = Parameters<Db['run']>[0]

const DUPLICATE_COLUMN = 'duplicate column name'

const addColumn = async (db: Db, statement: Statement): Promise<void> => {
  try {
    await db.run(statement)
  } catch (error) {
    if (!String(error).includes(DUPLICATE_COLUMN)) {
      throw error
    }
  }
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`research_scenarios\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`name\` text NOT NULL,
  	\`value_per_share\` numeric,
  	\`probability_pct\` numeric,
  	\`note\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`research\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`research_scenarios_order_idx\` ON \`research_scenarios\` (\`_order\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`research_scenarios_parent_id_idx\` ON \`research_scenarios\` (\`_parent_id\`);`,
  )
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`_research_v_version_scenarios\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text NOT NULL,
  	\`value_per_share\` numeric,
  	\`probability_pct\` numeric,
  	\`note\` text,
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_research_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_research_v_version_scenarios_order_idx\` ON \`_research_v_version_scenarios\` (\`_order\`);`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_research_v_version_scenarios_parent_id_idx\` ON \`_research_v_version_scenarios\` (\`_parent_id\`);`,
  )
  await addColumn(
    db,
    sql`ALTER TABLE \`user_settings\` ADD \`ledger_upside_basis\` text DEFAULT 'point' NOT NULL;`,
  )
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('irreversible: restore from the pre-migration export instead')
}
