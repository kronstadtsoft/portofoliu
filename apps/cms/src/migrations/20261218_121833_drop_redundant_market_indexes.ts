import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`DROP INDEX \`prices_symbol_idx\`;`)
  await db.run(sql`DROP INDEX \`fx_rates_base_idx\`;`)
  await db.run(sql`DROP INDEX \`fx_rates_quote_idx\`;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`CREATE INDEX \`prices_symbol_idx\` ON \`prices\` (\`symbol\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_base_idx\` ON \`fx_rates\` (\`base\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_quote_idx\` ON \`fx_rates\` (\`quote\`);`)
}
