import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'
import { createLocalReq } from 'payload'
import { provisionAccount } from '../auth/provision'

// ALTER TABLE only. The generated rebuild drops `users`, and D1 enforces foreign keys during
// a DROP, so every session would cascade away and every tenant row lose its owner.
export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`users\` ADD COLUMN \`suspended_at\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD COLUMN \`verification_requested_at\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD COLUMN \`status_next\` text DEFAULT 'active' NOT NULL;`)
  await db.run(
    sql`UPDATE \`users\` SET \`status_next\` = CASE WHEN \`status\` IN ('rejected', 'suspended') THEN 'suspended' ELSE 'active' END;`,
  )
  await db.run(
    sql`UPDATE \`users\` SET \`suspended_at\` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE \`status_next\` = 'suspended';`,
  )
  await db.run(sql`DROP INDEX \`users_status_idx\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`status\`;`)
  await db.run(sql`ALTER TABLE \`users\` RENAME COLUMN \`status_next\` TO \`status\`;`)
  await db.run(sql`CREATE INDEX \`users_status_idx\` ON \`users\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`users_suspended_at_idx\` ON \`users\` (\`suspended_at\`);`)

  // A confirmed account that was still pending was never provisioned; it is active now.
  // Select only the columns that exist at this point in the migration chain so later fields on
  // `users` never break fresh-database replays.
  const { docs } = await payload.find({
    collection: 'users',
    depth: 0,
    overrideAccess: true,
    pagination: false,
    req,
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      _verified: true,
    },
    where: {
      and: [
        { role: { equals: 'member' } },
        { status: { equals: 'active' } },
        { _verified: { equals: true } },
      ],
    },
  })
  for (const member of docs) {
    await provisionAccount(
      member.id,
      await createLocalReq({ user: { ...member, collection: 'users' } }, payload),
    )
  }
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(
    sql`ALTER TABLE \`users\` ADD COLUMN \`status_prev\` text DEFAULT 'pending' NOT NULL;`,
  )
  await db.run(
    sql`UPDATE \`users\` SET \`status_prev\` = CASE \`status\` WHEN 'suspended' THEN 'suspended' ELSE 'approved' END;`,
  )
  await db.run(sql`DROP INDEX \`users_status_idx\`;`)
  await db.run(sql`DROP INDEX \`users_suspended_at_idx\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`status\`;`)
  await db.run(sql`ALTER TABLE \`users\` RENAME COLUMN \`status_prev\` TO \`status\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`suspended_at\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`verification_requested_at\`;`)
  await db.run(sql`CREATE INDEX \`users_status_idx\` ON \`users\` (\`status\`);`)
}
