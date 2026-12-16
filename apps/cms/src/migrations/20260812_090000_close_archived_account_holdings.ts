import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

const BACKFILL_CLOSED_AT = '2026-08-12T00:00:00.000Z'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(
    sql`UPDATE \`holdings\` SET \`closed_at\` = ${BACKFILL_CLOSED_AT} WHERE \`closed_at\` IS NULL AND \`account_id\` IN (SELECT \`id\` FROM \`accounts\` WHERE \`archived\` = 1);`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(
    sql`UPDATE \`holdings\` SET \`closed_at\` = NULL WHERE \`closed_at\` = ${BACKFILL_CLOSED_AT} AND \`account_id\` IN (SELECT \`id\` FROM \`accounts\` WHERE \`archived\` = 1);`,
  )
}
