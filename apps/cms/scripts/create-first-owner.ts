import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import config from '@payload-config'
import { createLocalReq, getPayload } from 'payload'
import { provisionAccount } from '../src/auth/provision'

const email = process.env['OWNER_EMAIL']
const password = process.env['OWNER_PASSWORD']

if (!email || !password) {
  throw new Error('OWNER_EMAIL and OWNER_PASSWORD must both be set.')
}

const credentialsPath = fileURLToPath(new URL('../.admin-credentials.local', import.meta.url))

const payload = await getPayload({ config })

// On the count of the whole collection, not of this address. A second active owner
// minted past that weaker guard would also take `.admin-credentials.local` with it,
// overwriting the key `apps/prices` runs on locally.
const { totalDocs } = await payload.count({ collection: 'users', overrideAccess: true })

if (totalDocs > 0) {
  throw new Error(
    `This database already holds ${totalDocs} account(s). This script builds the first ` +
      'one of an empty database; it is not a repair tool for one already in use.',
  )
}

const apiKey = randomUUID()

const owner = await payload.create({
  collection: 'users',
  data: { name: 'first owner', email, password, role: 'member', status: 'active', plan: 'free' },
  disableVerificationEmail: true,
  overrideAccess: true,
})

// `stampSignupDefaults` forces every create it does not recognise as the owner's own act
// down to a member, and the first account of an empty database has no owner to make it.
// Promoting afterwards is the one sanctioned way past that guard.
const promoted = await payload.update({
  collection: 'users',
  id: owner.id,
  data: { role: 'owner', _verified: true, enableAPIKey: true, apiKey },
  overrideAccess: true,
})

await provisionAccount(
  owner.id,
  await createLocalReq({ user: { ...promoted, collection: 'users' } }, payload),
)

writeFileSync(credentialsPath, `EMAIL=${email}\nPASSWORD=${password}\nAPI_KEY=${apiKey}\n`)

console.log(`Seeded owner ${email} (id ${owner.id}); credentials at ${credentialsPath}.`)
process.exit(0)
