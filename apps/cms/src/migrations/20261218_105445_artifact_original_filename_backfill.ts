import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(
    sql`UPDATE \`artifacts\` SET \`original_filename\` = \`filename\` WHERE \`original_filename\` IS NULL;`,
  )
}

export async function down(_: MigrateDownArgs): Promise<void> {
  // The backfill copies a name the row already had; there is nothing to undo.
}
