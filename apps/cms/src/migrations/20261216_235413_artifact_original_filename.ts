import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`artifacts\` ADD \`original_filename\` text;`)
  await db.run(
    sql`UPDATE \`artifacts\` SET \`original_filename\` = \`filename\` WHERE \`original_filename\` IS NULL;`,
  )
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`artifacts\` DROP COLUMN \`original_filename\`;`)
}
