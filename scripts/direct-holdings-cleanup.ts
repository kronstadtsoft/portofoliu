import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

const DEFAULT_ORIGIN = 'https://cms.portofoliu.app'

const FAKE_ACCOUNT_NAMES = ['Apartment Brasov', 'Home Safe'] as const

const PAGE_LIMIT = 200

interface AccountDoc {
  readonly id: number
  readonly name: string
}

interface HoldingDoc {
  readonly id: number
  readonly name: string
}

interface Listed<TDoc> {
  readonly docs?: readonly TDoc[]
  readonly hasNextPage?: boolean
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const credentialsPath = path.join(repoRoot, 'apps', 'cms', '.admin-credentials.local')

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const isProductionRun = args.includes('--production')
const origin = (args.find((value) => !value.startsWith('--')) ?? DEFAULT_ORIGIN).replace(/\/+$/, '')
const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(origin)

if (!isLocal && !isProductionRun) {
  console.error(
    `Refusing to clean up ${origin}: that is not a local CMS.\n` +
      'Re-run with --production if you really mean to write to the deployed database.',
  )
  process.exit(1)
}

const credentials = parseEnv(readFileSync(credentialsPath, 'utf8'))

const credential = (name: string): string => {
  const value = credentials[name]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`No ${name} in ${credentialsPath}. See apps/cms/README.md.`)
  }
  return value.trim()
}

const login = async (): Promise<string> => {
  const response = await fetch(`${origin}/api/users/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email: credential('EMAIL'), password: credential('PASSWORD') }),
  })
  if (!response.ok) {
    throw new Error(`POST /api/users/login -> ${response.status} (response body withheld)`)
  }
  const body = (await response.json()) as { token?: string }
  const token = body.token ?? ''
  if (token === '') {
    throw new Error('The CMS accepted the login but returned no token.')
  }
  return token
}

const token = await login()

const request = async (method: string, endpoint: string, body?: unknown): Promise<unknown> => {
  const response = await fetch(`${origin}/api/${endpoint}`, {
    method,
    headers: {
      Cookie: `payload-token=${token}`,
      Origin: origin,
      'Content-Type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!response.ok) {
    throw new Error(`${method} /api/${endpoint} -> ${response.status} ${await response.text()}`)
  }
  return response.json()
}

const listAll = async <TDoc>(collection: string, filter: string): Promise<readonly TDoc[]> => {
  const found: TDoc[] = []
  let page = 1
  let more = true
  while (more) {
    const query = new URLSearchParams({ depth: '0', limit: String(PAGE_LIMIT), page: String(page) })
    const body = (await request('GET', `${collection}?${filter}&${query.toString()}`)) as
      | Listed<TDoc>
      | undefined
    found.push(...(body?.docs ?? []))
    more = body?.hasNextPage === true
    page += 1
  }
  return found
}

const ownId = async (): Promise<number> => {
  const body = (await request('GET', 'users/me')) as { user?: { id?: number } } | undefined
  const id = body?.user?.id
  if (typeof id !== 'number') {
    throw new Error('GET /api/users/me returned no user id.')
  }
  return id
}

const owner = await ownId()

const mine = `where[owner][equals]=${owner}`

const accountsNamed = (name: string): Promise<readonly AccountDoc[]> =>
  listAll<AccountDoc>('accounts', `where[name][equals]=${encodeURIComponent(name)}&${mine}`)

const holdingsIn = (accountId: number): Promise<readonly HoldingDoc[]> =>
  listAll<HoldingDoc>('holdings', `where[account][equals]=${accountId}&${mine}`)

console.log(`${dryRun ? 'Planning against' : 'Cleaning up'} ${origin} for user #${owner} only`)

let released = 0
let removed = 0

for (const name of FAKE_ACCOUNT_NAMES) {
  const accounts = await accountsNamed(name)
  if (accounts.length === 0) {
    console.log(`- "${name}": no such account, nothing to do.`)
  }
  for (const account of accounts) {
    const holdings = await holdingsIn(account.id)
    console.log(`- "${account.name}" (#${account.id}): ${holdings.length} holding(s) to release.`)
    for (const holding of holdings) {
      console.log(
        `    ${dryRun ? 'would release' : 'releasing'} "${holding.name}" (#${holding.id})`,
      )
      if (!dryRun) {
        await request('PATCH', `holdings/${holding.id}`, { account: null })
        released += 1
      }
    }
    console.log(`    ${dryRun ? 'would delete' : 'deleting'} account #${account.id}`)
    if (!dryRun) {
      await request('DELETE', `accounts/${account.id}`)
      removed += 1
    }
  }
}

console.log(
  dryRun
    ? 'Dry run: nothing was written.'
    : `Released ${released} holding(s) to held-directly and deleted ${removed} account(s).`,
)
