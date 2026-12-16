import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(
    sql`UPDATE \`holdings\` SET \`kind\` = 'liability', \`manual_value_amount\` = -\`manual_value_amount\` WHERE \`manual_value_amount\` < 0;`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(
    sql`UPDATE \`holdings\` SET \`kind\` = 'other', \`manual_value_amount\` = -\`manual_value_amount\` WHERE \`kind\` = 'liability' AND \`manual_value_amount\` > 0;`,
  )
}
