import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`users\` ADD \`has_password\` integer DEFAULT true;`)
  await db.run(
    sql`CREATE TABLE \`users_identities\` (
      \`_order\` integer NOT NULL,
      \`_parent_id\` integer NOT NULL,
      \`id\` text PRIMARY KEY NOT NULL,
      \`provider\` text NOT NULL,
      \`subject\` text NOT NULL,
      \`email\` text,
      \`revocation_token\` text,
      FOREIGN KEY (\`_parent_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );`,
  )
  await db.run(
    sql`CREATE INDEX \`users_identities_order_idx\` ON \`users_identities\` (\`_order\`);`,
  )
  await db.run(
    sql`CREATE INDEX \`users_identities_parent_id_idx\` ON \`users_identities\` (\`_parent_id\`);`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX \`users_identities_provider_subject_idx\` ON \`users_identities\` (\`provider\`,\`subject\`);`,
  )
  await db.run(
    sql`CREATE INDEX \`users_identities_parent_provider_idx\` ON \`users_identities\` (\`_parent_id\`,\`provider\`);`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX \`users_identities_parent_provider_idx\`;`)
  await db.run(sql`DROP INDEX \`users_identities_provider_subject_idx\`;`)
  await db.run(sql`DROP INDEX \`users_identities_parent_id_idx\`;`)
  await db.run(sql`DROP INDEX \`users_identities_order_idx\`;`)
  await db.run(sql`DROP TABLE \`users_identities\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`has_password\`;`)
}
