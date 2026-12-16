import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

// Columns Payload 3.90 adds. `users.reset_password_requested_at` records the last
// password-reset request; `artifacts._objectkey` is the storage plugin's per-object folder
// segment, and a null value keeps resolving objects by `prefix` alone, as every existing
// artifact was stored. Both are additive and nullable, so no table is rebuilt
// (docs/operations.md#migration-rules).
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`artifacts\` ADD \`_objectkey\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`reset_password_requested_at\` text;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`artifacts\` DROP COLUMN \`_objectkey\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`reset_password_requested_at\`;`)
}
