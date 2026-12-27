import { getCloudflareContext } from '@opennextjs/cloudflare'
import {
  describeError,
  TENANT_COLLECTION_SLUGS,
  type TenantCollectionSlug,
} from '@portfolio/shared'
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate'
import type { Endpoint, PayloadRequest, Where } from 'payload'
import { isHuman } from '../access/owner'
import { originalNameOf } from '../hooks/artifactFile'
import { researchMarkdown, researchPath } from './exportResearch'
import {
  accountsCsv,
  holdingsCsv,
  type Row,
  slimSnapshots,
  snapshotsCsv,
  transactionsCsv,
} from './exportTables'
import { carriesFrontDoorSecret } from './frontDoor'
import { FORBIDDEN, NOT_ALLOWED, NOT_SIGNED_IN, refusal, UNAUTHORIZED } from './mintKey'

const DEFLATE_LEVEL = 6

const VERSION_PAGE = 250

const MEMBER_READ = { depth: 0, overrideAccess: false } as const

const README = `Portofoliu — a copy of your ledger

To read in a spreadsheet or a text editor:

holdings.csv          every holding, closed ones too, with the value from the
                      latest daily total
accounts.csv          every account
transactions.csv      every purchase, sale, dividend, interest and fee you recorded
snapshots.csv         your net worth, assets and debts on each recorded day
research/<id>-<company>.md
                      each research note as Markdown

The complete record, in JSON:

account.json          your sign-in record, without the password or any secret
records/<kind>.json   every record of one kind: accounts, holdings, research,
                      snapshots, transactions, events, alerts, alert-events,
                      tags, policies, checklist-templates, user-settings,
                      api-keys (without the key itself), api-key-usage,
                      calendar-links (without the link itself), two-step (when
                      it was turned on, without its secret or recovery codes)
                      and push-devices (phones that receive price alerts,
                      without the address Apple or Google gave each one)
versions/<kind>.json  the saved history of holdings, research notes and policies
files.json            where each uploaded document sits in files/
files/                every document you uploaded, named <record id>-<file name>

The CSV files use a comma between fields and a point for decimals. A cell that
would start with =, +, -, @ or a tab starts with an apostrophe instead, so a
spreadsheet shows it as text and never runs it as a formula.
`

class DownloadCancelled extends Error {}

interface ZipOut {
  readonly zip: Zip
  readonly flush: () => Promise<void>
}

const ownedBy = (id: number): Where => ({ owner: { equals: id } })

// fflate hands chunks to a synchronous callback. Collecting them and writing them out after
// each push is what lets the stream's backpressure pace the reads, rather than buffering a
// member's whole ledger and 200 MB of documents in the isolate.
const zipOut = (writer: WritableStreamDefaultWriter<Uint8Array>): ZipOut => {
  const pending: Uint8Array[] = []
  let failure: Error | null = null
  const zip = new Zip((error, chunk) => {
    if (error === null) {
      pending.push(chunk)
    } else {
      failure = error
    }
  })

  const flush = async (): Promise<void> => {
    if (failure !== null) {
      throw failure
    }
    for (const chunk of pending.splice(0)) {
      try {
        await writer.write(chunk)
      } catch (error) {
        throw new DownloadCancelled('the browser stopped reading the export', { cause: error })
      }
    }
  }

  return { flush, zip }
}

const push = async (
  out: ZipOut,
  entry: ZipDeflate | ZipPassThrough,
  chunk: Uint8Array,
  final: boolean,
): Promise<void> => {
  entry.push(chunk, final)
  await out.flush()
}

const deflated = (out: ZipOut, name: string): ZipDeflate => {
  const entry = new ZipDeflate(name, { level: DEFLATE_LEVEL })
  out.zip.add(entry)
  return entry
}

const addText = (out: ZipOut, name: string, text: string): Promise<void> =>
  push(out, deflated(out, name), strToU8(text), true)

const addJson = (out: ZipOut, name: string, value: unknown): Promise<void> =>
  addText(out, name, JSON.stringify(value))

// An allowlist, because the row also carries the operator's Payload API key and the session
// list, neither of which belongs in a file the member downloads.
const readAccount = async (req: PayloadRequest, id: number): Promise<Row> => {
  const doc = await req.payload.findByID({ collection: 'users', depth: 0, id, req })

  return {
    id: doc.id,
    email: doc.email,
    name: doc.name ?? null,
    role: doc.role,
    status: doc.status,
    plan: doc.plan,
    verified: doc._verified ?? false,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  }
}

// Read as the member rather than through findOwnRows: overrideAccess would also lift field
// access, and an api-keys row read with it carries keyHash.
const addRecords = async (
  out: ZipOut,
  req: PayloadRequest,
  id: number,
  collection: TenantCollectionSlug,
): Promise<readonly Row[]> => {
  const { docs } = await req.payload.find({
    ...MEMBER_READ,
    collection,
    pagination: false,
    req,
    where: ownedBy(id),
  })
  await addJson(out, `records/${collection}.json`, docs)

  return docs.map((doc) => Object.fromEntries(Object.entries(doc)))
}

// Versions are paged into one JSON array: a full tenant keeps up to a hundred per document,
// which is more than an isolate holds at once.
const addVersions = async (
  out: ZipOut,
  req: PayloadRequest,
  id: number,
  collection: TenantCollectionSlug,
): Promise<void> => {
  const entry = deflated(out, `versions/${collection}.json`)
  let separator = '['
  let page = 1
  let more = true

  while (more) {
    const result = await req.payload.findVersions({
      ...MEMBER_READ,
      collection,
      limit: VERSION_PAGE,
      page,
      req,
      where: { 'version.owner': { equals: id } },
    })
    for (const doc of result.docs) {
      await push(out, entry, strToU8(`${separator}${JSON.stringify(doc)}`), false)
      separator = ','
    }
    more = result.hasNextPage
    page += 1
  }

  await push(out, entry, strToU8(separator === '[' ? '[]' : ']'), true)
}

const artifactBucket = (): R2Bucket => {
  try {
    return getCloudflareContext().env.R2
  } catch (error) {
    throw new Error('the R2 binding is out of reach, so the uploaded files cannot be exported', {
      cause: error,
    })
  }
}

const addFile = async (out: ZipOut, bucket: R2Bucket, doc: Row): Promise<string | null> => {
  const filename = typeof doc['filename'] === 'string' ? doc['filename'] : ''
  const object = filename === '' ? null : await bucket.get(filename)

  if (object === null) {
    return null
  }

  const original = typeof doc['originalFilename'] === 'string' ? doc['originalFilename'] : filename
  const path = `files/${String(doc['id'])}-${originalNameOf(original)}`
  const entry = new ZipPassThrough(path)
  out.zip.add(entry)

  const reader = object.body.getReader()
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    await push(out, entry, read.value, false)
  }
  await push(out, entry, new Uint8Array(0), true)

  return path
}

const versioned = (req: PayloadRequest, collection: TenantCollectionSlug): boolean =>
  Boolean(req.payload.collections[collection].config.versions)

// The collections the tables, notes and files are built from after their records are written.
const READ_AGAIN: ReadonlySet<TenantCollectionSlug> = new Set([
  'accounts',
  'artifacts',
  'holdings',
  'research',
  'snapshots',
  'tags',
  'transactions',
])

const writeArchive = async (
  req: PayloadRequest,
  id: number,
  writer: WritableStreamDefaultWriter<Uint8Array>,
): Promise<void> => {
  const out = zipOut(writer)
  const records = new Map<TenantCollectionSlug, readonly Row[]>()
  const rowsOf = (collection: TenantCollectionSlug): readonly Row[] => records.get(collection) ?? []

  await addJson(out, 'account.json', await readAccount(req, id))
  for (const collection of TENANT_COLLECTION_SLUGS) {
    const rows = await addRecords(out, req, id, collection)
    if (READ_AGAIN.has(collection)) {
      records.set(collection, collection === 'snapshots' ? slimSnapshots(rows) : rows)
    }
    if (versioned(req, collection)) {
      await addVersions(out, req, id, collection)
    }
  }

  const accounts = rowsOf('accounts')
  const snapshots = rowsOf('snapshots')
  await addText(out, 'holdings.csv', holdingsCsv(rowsOf('holdings'), accounts, snapshots))
  await addText(out, 'accounts.csv', accountsCsv(accounts))
  await addText(out, 'snapshots.csv', snapshotsCsv(snapshots))
  await addText(
    out,
    'transactions.csv',
    transactionsCsv(rowsOf('transactions'), rowsOf('holdings')),
  )
  const tagNames = new Map(rowsOf('tags').map((tag) => [tag['id'], tag['name']]))
  for (const note of rowsOf('research')) {
    await addText(out, researchPath(note), researchMarkdown(note, tagNames))
  }

  const artifacts = rowsOf('artifacts')

  const files: { readonly artifact: unknown; readonly path: string | null }[] = []
  const bucket = artifacts.length === 0 ? null : artifactBucket()
  for (const doc of artifacts) {
    files.push({
      artifact: doc['id'],
      path: bucket === null ? null : await addFile(out, bucket, doc),
    })
  }

  await addJson(out, 'files.json', files)
  await addText(out, 'README.txt', README)
  out.zip.end()
  await out.flush()
}

const exportAccount: Endpoint = {
  path: '/export',
  method: 'get',
  handler: async (req) => {
    const { user } = req

    if (user === null) {
      return refusal(NOT_SIGNED_IN, UNAUTHORIZED)
    }

    if (!(isHuman(user) && (await carriesFrontDoorSecret(req.headers)))) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }

    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const writer = writable.getWriter()

    writeArchive(req, user.id, writer)
      .then(
        () => writer.close(),
        async (error: unknown) => {
          const entry = { err: describeError(error), userId: user.id }
          if (error instanceof DownloadCancelled) {
            req.payload.logger.info({ msg: 'an account export was cancelled', ...entry })
          } else {
            req.payload.logger.error({ msg: 'the account export failed part-way', ...entry })
          }
          await writer.abort(error)
        },
      )
      .catch(() => undefined)

    return new Response(readable, {
      headers: {
        'Cache-Control': 'private, no-store, max-age=0',
        'Content-Type': 'application/zip',
      },
    })
  },
}

export { exportAccount }
