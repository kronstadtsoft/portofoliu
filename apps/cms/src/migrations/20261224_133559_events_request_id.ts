import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

// `20261221_093000_social_identities` was committed without a snapshot, so the generator repeated
// its `users` changes here. They are removed by hand; the snapshot beside this file covers both.
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`events\` ADD \`request_id\` text;`)
  await db.run(
    sql`CREATE UNIQUE INDEX \`owner_requestId_4_idx\` ON \`events\` (\`owner_id\`,\`request_id\`);`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX \`owner_requestId_4_idx\`;`)
  await db.run(sql`ALTER TABLE \`events\` DROP COLUMN \`request_id\`;`)
}
