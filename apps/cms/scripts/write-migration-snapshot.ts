import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import type { SQLiteAdapter } from '@payloadcms/db-d1-sqlite'
import { type DatabaseAdapter, getPayload } from 'payload'
import config from '../src/payload.config'

const [, , name] = process.argv
if (!name) {
  throw new Error('usage: payload run scripts/write-migration-snapshot.ts <migration-file-stem>')
}

const payload = await getPayload({ config })
const db = payload.db as DatabaseAdapter & SQLiteAdapter
const { generateDrizzleJson } = db.requireDrizzleKit()
const snapshot = await generateDrizzleJson(db.schema)
const target = path.join(db.migrationDir, `${name}.json`)
fs.writeFileSync(target, `${JSON.stringify(snapshot, null, 2)}\n`)
console.log(`wrote ${target}`)
process.exit(0)
