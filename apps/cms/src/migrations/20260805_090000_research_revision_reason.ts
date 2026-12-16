import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

type Db = MigrateUpArgs['db']

type Statement = Parameters<Db['run']>[0]

const DUPLICATE_COLUMN = 'duplicate column name'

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
  await addColumn(db, sql`ALTER TABLE \`research\` ADD \`revision_reason\` text;`)
  await addColumn(db, sql`ALTER TABLE \`_research_v\` ADD \`version_revision_reason\` text;`)
  await addColumn(
    db,
    sql`ALTER TABLE \`user_settings\` ADD \`anchoring_streak_threshold\` numeric DEFAULT 3 NOT NULL;`,
  )
  await addColumn(
    db,
    sql`ALTER TABLE \`user_settings\` ADD \`anchoring_flag_enabled\` integer DEFAULT true;`,
  )
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('irreversible: restore from the pre-migration export instead')
}
