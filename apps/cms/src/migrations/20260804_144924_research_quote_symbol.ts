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
  await addColumn(db, sql`ALTER TABLE \`research\` ADD \`quote_symbol\` text;`)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`research_quote_symbol_idx\` ON \`research\` (\`quote_symbol\`);`,
  )
  await addColumn(db, sql`ALTER TABLE \`_research_v\` ADD \`version_quote_symbol\` text;`)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS \`_research_v_version_version_quote_symbol_idx\` ON \`_research_v\` (\`version_quote_symbol\`);`,
  )
  await addColumn(
    db,
    sql`ALTER TABLE \`user_settings\` ADD \`research_quote_symbol_cap\` numeric;`,
  )
  await db.run(
    sql`UPDATE \`research\` SET \`quote_symbol\` = \`ticker\` WHERE \`ticker\` IS NOT NULL AND trim(\`ticker\`) != '' AND EXISTS (SELECT 1 FROM \`prices\` WHERE \`prices\`.\`symbol\` = \`research\`.\`ticker\`);`,
  )
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('irreversible: restore from the pre-migration export instead')
}
