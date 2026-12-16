import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

const NEVER_FIRES = sql`SELECT \`id\` FROM \`alerts\` WHERE \`rule\` IN ('crosses-above', 'crosses-below') AND \`threshold\` <= 0`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(
    sql`DELETE FROM \`payload_locked_documents_rels\` WHERE \`alerts_id\` IN (${NEVER_FIRES});`,
  )
  await db.run(sql`DELETE FROM \`alerts\` WHERE \`id\` IN (${NEVER_FIRES});`)
}

export async function down(_: MigrateDownArgs): Promise<void> {
  throw new Error('irreversible: restore from the pre-migration export instead')
}
