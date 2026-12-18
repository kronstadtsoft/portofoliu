import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`accounts\` ADD \`request_id\` text;`)
  await db.run(sql`CREATE UNIQUE INDEX \`owner_requestId_idx\` ON \`accounts\` (\`owner_id\`,\`request_id\`);`)
  await db.run(sql`ALTER TABLE \`holdings\` ADD \`request_id\` text;`)
  await db.run(sql`CREATE UNIQUE INDEX \`owner_requestId_1_idx\` ON \`holdings\` (\`owner_id\`,\`request_id\`);`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` ADD \`version_request_id\` text;`)
  await db.run(sql`CREATE INDEX \`version_owner_version_requestId_idx\` ON \`_holdings_v\` (\`version_owner_id\`,\`version_request_id\`);`)
  await db.run(sql`ALTER TABLE \`research\` ADD \`request_id\` text;`)
  await db.run(sql`CREATE UNIQUE INDEX \`owner_requestId_2_idx\` ON \`research\` (\`owner_id\`,\`request_id\`);`)
  await db.run(sql`ALTER TABLE \`_research_v\` ADD \`version_request_id\` text;`)
  await db.run(sql`CREATE INDEX \`version_owner_version_requestId_1_idx\` ON \`_research_v\` (\`version_owner_id\`,\`version_request_id\`);`)
  await db.run(sql`ALTER TABLE \`alerts\` ADD \`request_id\` text;`)
  await db.run(sql`CREATE UNIQUE INDEX \`owner_requestId_3_idx\` ON \`alerts\` (\`owner_id\`,\`request_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX \`owner_requestId_idx\`;`)
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`request_id\`;`)
  await db.run(sql`DROP INDEX \`owner_requestId_1_idx\`;`)
  await db.run(sql`ALTER TABLE \`holdings\` DROP COLUMN \`request_id\`;`)
  await db.run(sql`DROP INDEX \`version_owner_version_requestId_idx\`;`)
  await db.run(sql`ALTER TABLE \`_holdings_v\` DROP COLUMN \`version_request_id\`;`)
  await db.run(sql`DROP INDEX \`owner_requestId_2_idx\`;`)
  await db.run(sql`ALTER TABLE \`research\` DROP COLUMN \`request_id\`;`)
  await db.run(sql`DROP INDEX \`version_owner_version_requestId_1_idx\`;`)
  await db.run(sql`ALTER TABLE \`_research_v\` DROP COLUMN \`version_request_id\`;`)
  await db.run(sql`DROP INDEX \`owner_requestId_3_idx\`;`)
  await db.run(sql`ALTER TABLE \`alerts\` DROP COLUMN \`request_id\`;`)
}
